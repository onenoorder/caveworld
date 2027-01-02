import { Vector3 } from 'three';
import { GraphNode } from '.';

export interface IGraph {
  AddNode(node: GraphNode): void;
  AddPosition(position: Vector3): void;
  // CAV-038: membership probe for reachability-aware stand-cell selection —
  // the Graph implementation always had it; the interface now declares it.
  HasPosition(position: Vector3): boolean;
  ShortestUnweightedPath(from: Vector3, to: Vector3): GraphNode[];
}