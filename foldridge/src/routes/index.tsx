import { createFileRoute } from "@tanstack/react-router";
import { FlightScene } from "@/game/FlightScene";

export const Route = createFileRoute("/")({ component: Home });

function Home() {
  return (
    <main className="flight-root">
      <FlightScene />
    </main>
  );
}
