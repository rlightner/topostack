import { anchoredCenter, placementAt } from "./anchor.js";
import { labelInkExtent } from "./labels.js";
import { annotationFits } from "./label-placement.js";
import { cropBoundary } from "../primitives/crop.js";
import { rotatedPoint } from "../primitives/geometry2d.js";
import type { OperationPath, PlacedTextV1, Point2D, ProjectConfigV1 } from "../types.js";

export const PLACED_TEXT_PREFIX = "map-text-";

function layout(project: ProjectConfigV1, text: PlacedTextV1) {
  const style = { font: text.font ?? project.textStyle.font, sizeMm: text.sizeMm };
  const label = text.text.trim();
  const rotation = text.rotationDeg * Math.PI / 180;
  const { minX, minY, maxX, maxY } = labelInkExtent(label, style);
  const width = Math.max(2, maxX - minX);
  const height = Math.max(2, maxY - minY);
  const corners = [{ x: -width / 2, y: -height / 2 }, { x: width / 2, y: -height / 2 }, { x: width / 2, y: height / 2 }, { x: -width / 2, y: height / 2 }];
  const zero = { x: 0, y: 0 };
  const turned = corners.map((point) => rotatedPoint(point, zero, rotation));
  const halfWidth = Math.max(...turned.map(({ x }) => Math.abs(x)));
  const halfHeight = Math.max(...turned.map(({ y }) => Math.abs(y)));
  const radius = Math.hypot(width, height) / 2;
  const offset = rotatedPoint({ x: -(minX + maxX) / 2, y: -(minY + maxY) / 2 }, zero, rotation);
  return { style, label, rotation, turned, halfWidth, halfHeight, radius, offset };
}

export function placedTextCenter(project: ProjectConfigV1, text: PlacedTextV1): Point2D {
  const { halfWidth, halfHeight, radius } = layout(project, text);
  return anchoredCenter(project, text.placement, halfWidth, halfHeight, radius);
}

export function placedTextPlacementAt(project: ProjectConfigV1, text: PlacedTextV1, point: Point2D) {
  const { halfWidth, halfHeight, radius } = layout(project, text);
  return placementAt(project, point, halfWidth, halfHeight, radius);
}

export function placedTextFootprint(project: ProjectConfigV1, text: PlacedTextV1): Point2D[] {
  const { turned, halfWidth, halfHeight, radius } = layout(project, text);
  const center = anchoredCenter(project, text.placement, halfWidth, halfHeight, radius);
  return turned.map((point) => ({ x: center.x + point.x, y: center.y + point.y }));
}

export function placedTextMarking(project: ProjectConfigV1, text: PlacedTextV1): OperationPath {
  const { style, label, rotation, halfWidth, halfHeight, radius, offset } = layout(project, text);
  const center = anchoredCenter(project, text.placement, halfWidth, halfHeight, radius);
  return {
    id: PLACED_TEXT_PREFIX + text.id,
    operation: "engrave",
    kind: "label",
    points: [{ x: center.x + offset.x, y: center.y + offset.y }],
    label,
    labelRotationRad: rotation,
    textStyle: style,
  };
}

export function placedTextFits(project: ProjectConfigV1, text: PlacedTextV1, crop = cropBoundary(project)): boolean {
  return annotationFits(placedTextMarking(project, text), project.lineStyle.annotationMm / 2, crop);
}
