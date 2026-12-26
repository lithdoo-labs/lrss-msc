// WZ spots are relative to the background origin. Keep all drawing in source
// pixels so the same transform can later carry the position marker.
export function spotAnchor(background, spot) {
  return [background.origin[0] + spot.position[0], background.origin[1] + spot.position[1]];
}

export function frameRect([x, y], {origin, width, height}) {
  return {x: x - origin[0], y: y - origin[1], width, height};
}

export function fitWorldMap({width, height}, availableWidth, availableHeight) {
  if (availableWidth <= 0 || availableHeight <= 0) return null;
  const scale = Math.min(availableWidth / width, availableHeight / height);
  return {
    x: (availableWidth - width * scale) / 2,
    y: (availableHeight - height * scale) / 2,
    scale,
  };
}
