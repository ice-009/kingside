import { useParams } from "react-router";
import { Placeholder } from "./placeholder.tsx";

export function Component() {
  const { id } = useParams();
  return <Placeholder title={`Player ${id}`} builtBy="the player profile epic (#2)" />;
}
