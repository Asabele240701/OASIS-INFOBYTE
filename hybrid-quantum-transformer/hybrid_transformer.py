"""
Hybrid quantum-classical transformer: a minimal, runnable example.

A tiny transformer encoder (classical, PyTorch) reads a sentence. Its pooled
representation is squeezed down to a few numbers, encoded into qubits, passed
through a trainable quantum circuit (PennyLane), measured, and fed to a final
classical layer that predicts sentiment.

    tokens -> embedding -> transformer encoder -> mean pool      (classical)
           -> Linear(d_model -> n_qubits) -> tanh * pi            (classical)
           -> AngleEmbedding + StronglyEntanglingLayers -> <Z_i>  (quantum)
           -> Linear(n_qubits -> 2)                               (classical)

Everything trains end to end with ordinary backprop. On the simulator,
PennyLane differentiates the circuit directly; on real hardware it would use
the parameter-shift rule (2 circuit runs per gate parameter per gradient).

Note: the quantum "weights" are classical numbers (gate rotation angles).
What is quantum is the computation they parameterise.

Task: synthetic sentiment with negation, e.g.
    "the movie was not good"       -> negative
    "honestly the food was great"  -> positive
The word "not" flips the next sentiment word, so the model has to use
context rather than count words.

Run:
    python hybrid_transformer.py               # hybrid model
    python hybrid_transformer.py --classical   # same model, quantum layer
                                               # swapped for a classical one
"""

import argparse
import random
import time

import pennylane as qml
import torch
import torch.nn as nn

# ----------------------------------------------------------------------------
# 1. Synthetic dataset
# ----------------------------------------------------------------------------
POS = ["good", "great", "excellent", "amazing", "wonderful", "fun"]
NEG = ["bad", "awful", "terrible", "boring", "poor", "horrible"]
SUBJ = ["the movie", "the food", "the service", "the book", "the game", "the show"]
FILLER = ["honestly", "really", "overall", "i think", "to be fair", "frankly"]

PAD, UNK = "<pad>", "<unk>"


def make_sentence(rng):
    positive = rng.random() < 0.5
    negate = rng.random() < 0.4
    # If negated, pick the opposite word so the label still holds:
    # "not bad" -> positive, "not good" -> negative.
    word_is_pos = positive != negate
    word = rng.choice(POS if word_is_pos else NEG)
    parts = []
    if rng.random() < 0.5:
        parts.append(rng.choice(FILLER))
    parts += [rng.choice(SUBJ), "was"]
    if negate:
        parts.append("not")
    parts.append(word)
    return " ".join(parts).split(), int(positive)


def build_dataset(n, seed):
    rng = random.Random(seed)
    return [make_sentence(rng) for _ in range(n)]


def build_vocab(data):
    vocab = {PAD: 0, UNK: 1}
    for toks, _ in data:
        for t in toks:
            vocab.setdefault(t, len(vocab))
    return vocab


def encode(data, vocab, max_len):
    x = torch.zeros(len(data), max_len, dtype=torch.long)
    y = torch.tensor([label for _, label in data])
    for i, (toks, _) in enumerate(data):
        ids = [vocab.get(t, vocab[UNK]) for t in toks][:max_len]
        x[i, : len(ids)] = torch.tensor(ids)
    return x, y


# ----------------------------------------------------------------------------
# 2. Quantum layer
# ----------------------------------------------------------------------------
def make_quantum_layer(n_qubits, n_layers):
    dev = qml.device("default.qubit", wires=n_qubits)

    @qml.qnode(dev, interface="torch", diff_method="backprop")
    def circuit(inputs, weights):
        # Encode each classical feature as a rotation angle on one qubit.
        qml.AngleEmbedding(inputs, wires=range(n_qubits), rotation="Y")
        # Trainable entangling circuit: n_layers x n_qubits x 3 angles.
        qml.StronglyEntanglingLayers(weights, wires=range(n_qubits))
        # Read out one expectation value per qubit, each in [-1, 1].
        return [qml.expval(qml.PauliZ(w)) for w in range(n_qubits)]

    weight_shapes = {"weights": (n_layers, n_qubits, 3)}
    return qml.qnn.TorchLayer(circuit, weight_shapes)


# ----------------------------------------------------------------------------
# 3. Hybrid model
# ----------------------------------------------------------------------------
class HybridTransformer(nn.Module):
    def __init__(self, vocab_size, max_len, d_model=32, n_heads=4,
                 n_qubits=4, q_layers=2, classical=False):
        super().__init__()
        self.tok = nn.Embedding(vocab_size, d_model, padding_idx=0)
        self.pos = nn.Parameter(torch.randn(1, max_len, d_model) * 0.02)
        enc_layer = nn.TransformerEncoderLayer(
            d_model, n_heads, dim_feedforward=64, dropout=0.1, batch_first=True)
        self.encoder = nn.TransformerEncoder(enc_layer, num_layers=2,
                                             enable_nested_tensor=False)
        self.to_qubits = nn.Linear(d_model, n_qubits)
        if classical:
            # Baseline: same bottleneck width, classical non-linearity.
            self.middle = nn.Sequential(nn.Linear(n_qubits, n_qubits), nn.Tanh())
        else:
            self.middle = make_quantum_layer(n_qubits, q_layers)
        self.head = nn.Linear(n_qubits, 2)

    def forward(self, x):
        pad_mask = x == 0
        h = self.encoder(self.tok(x) + self.pos, src_key_padding_mask=pad_mask)
        keep = (~pad_mask).unsqueeze(-1).float()
        pooled = (h * keep).sum(1) / keep.sum(1).clamp(min=1)
        # Squash to [-pi, pi] so values make sense as rotation angles.
        angles = torch.tanh(self.to_qubits(pooled)) * torch.pi
        return self.head(self.middle(angles))


# ----------------------------------------------------------------------------
# 4. Training
# ----------------------------------------------------------------------------
def accuracy(model, x, y):
    model.eval()
    with torch.no_grad():
        return (model(x).argmax(-1) == y).float().mean().item()


def main():
    p = argparse.ArgumentParser()
    p.add_argument("--classical", action="store_true",
                   help="replace the quantum layer with a classical one")
    p.add_argument("--epochs", type=int, default=15)
    p.add_argument("--qubits", type=int, default=4)
    p.add_argument("--q-layers", type=int, default=2)
    p.add_argument("--seed", type=int, default=0)
    args = p.parse_args()

    torch.manual_seed(args.seed)
    train = build_dataset(1200, seed=args.seed)
    test = build_dataset(400, seed=args.seed + 1)
    vocab = build_vocab(train)
    max_len = 8
    xtr, ytr = encode(train, vocab, max_len)
    xte, yte = encode(test, vocab, max_len)

    model = HybridTransformer(len(vocab), max_len, n_qubits=args.qubits,
                              q_layers=args.q_layers, classical=args.classical)
    opt = torch.optim.Adam(model.parameters(), lr=3e-3)
    loss_fn = nn.CrossEntropyLoss()

    kind = "classical baseline" if args.classical else "HYBRID quantum-classical"
    n_q = sum(p.numel() for p in model.middle.parameters())
    n_all = sum(p.numel() for p in model.parameters())
    print(f"Model: {kind} | parameters: {n_all} total, {n_q} in middle layer")
    print(f"Train {len(train)} / test {len(test)} sentences, vocab {len(vocab)}")
    print("Example:", " ".join(train[0][0]), "->", "pos" if train[0][1] else "neg")

    t0 = time.time()
    for epoch in range(1, args.epochs + 1):
        model.train()
        perm = torch.randperm(len(xtr))
        total = 0.0
        for i in range(0, len(xtr), 32):
            idx = perm[i:i + 32]
            opt.zero_grad()
            loss = loss_fn(model(xtr[idx]), ytr[idx])
            loss.backward()
            opt.step()
            total += loss.item() * len(idx)
        print(f"epoch {epoch:2d}  loss {total / len(xtr):.4f}  "
              f"train acc {accuracy(model, xtr, ytr):.3f}  "
              f"test acc {accuracy(model, xte, yte):.3f}  "
              f"({time.time() - t0:.0f}s)")

    # Try a few hand-written sentences.
    model.eval()
    demo = ["the movie was not bad", "honestly the food was awful",
            "the show was not great", "overall the book was wonderful"]
    x, _ = encode([(s.split(), 0) for s in demo], vocab, max_len)
    with torch.no_grad():
        probs = model(x).softmax(-1)[:, 1]
    print("\nPredictions (P(positive)):")
    for s, pr in zip(demo, probs):
        print(f"  {pr:.2f}  {s}")

    if not args.classical:
        print("\nQuantum circuit (one sample):")
        qlayer = model.middle
        print(qml.draw(qlayer.qnode, level="device", decimals=2)(torch.zeros(args.qubits),
                                     qlayer.weights.detach()))


if __name__ == "__main__":
    main()
