// WZ spots are relative to the background origin. Keep all drawing in source
// pixels so the map and position marker share the same transform.
export function spotAnchor(background, spot) {
  return [background.origin[0] + spot.position[0], background.origin[1] + spot.position[1]];
}

export function frameRect([x, y], {origin, width, height}) {
  return {x: x - origin[0], y: y - origin[1], width, height};
}

// A field can appear on multiple maps. Only the displayed region owns this lookup.
export function positionMarker(region, mapId, curPos) {
  if (!mapId || !curPos?.length) return null;
  const spot = region.spots.find(spot => spot.mapIds.includes(mapId));
  if (!spot) return null;
  const anchor = spotAnchor(region.background, spot);
  let duration = 0;
  const frames = curPos.map(frame => {
    duration += frame.delayMs;
    return {...frameRect(anchor, frame), endMs: duration};
  });
  return {spotId: spot.id, frames, duration};
}

export function markerFrameAt({frames, duration}, elapsedMs) {
  const time = elapsedMs % duration;
  const frame = frames.find(frame => time < frame.endMs);
  return {frame, remainingMs: frame.endMs - time};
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
