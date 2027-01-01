// Both projection admission and painting must charge the padded canvas.
// A 326x134 Eruption wave rounds to 384x192 at 64px, over the budget for
// nine 20x101 arrows. These arrows move together, so finer buckets stay stable.
export function instanceSurface(frame, width, height, count, previous) {
  const arrow = frame.resource?.namespace === 'resource.Skill' &&
    frame.resource.key === 'skill/3211004/special/0/0';
  const unit = arrow ? 16 : 64;
  const w = Math.ceil(width / unit) * unit;
  const h = Math.ceil(height / unit) * unit;
  const budget = 4 * count * frame.width * frame.height;
  if (!previous) return w * h <= budget ? {width:w, height:h} : null;
  const retainedWidth = Math.max(w, Math.min(previous.width, 512));
  const retainedHeight = Math.max(h, Math.min(previous.height, 384));
  // Do not keep a larger wave's capacity when it would exceed this wave's cap.
  if (arrow && retainedWidth * retainedHeight > budget) return {width:w, height:h};
  return {width:retainedWidth, height:retainedHeight};
}
