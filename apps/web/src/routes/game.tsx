import { useParams } from "react-router";
import { Placeholder } from "./placeholder.tsx";

export function Component() {
  const { id } = useParams();
  return <Placeholder title={`Game ${id}`} builtBy="the game viewer epic (#58)" />;
}
