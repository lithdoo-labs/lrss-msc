// A canvas is allocated on first paint only. These plans hold dimensions, never pixels.
// Cap padding both absolutely (512 KiB RGBA) and relative to the smallest frame.
export const MAX_REUSABLE_PIXELS = 128 * 1024;

export function planSurfaces(frames) {
  const sizes = [];
  let box, smallest;
  for (const frame of frames) {
    const area = frame.width * frame.height;
    const width = Math.max(box?.width ?? 0, frame.width);
    const height = Math.max(box?.height ?? 0, frame.height);
    if (!box || width * height > MAX_REUSABLE_PIXELS || width * height > 6 * Math.min(smallest, area)) {
      box = {width: frame.width, height: frame.height};
      smallest = area;
    } else {
      box.width = width;
      box.height = height;
      smallest = Math.min(smallest, area);
    }
    sizes.push(box);
  }
  return sizes;
}

// Adjacent poses of similar dimensions can use the same capacity across actions.
// Do not let a single unusually large action inflate all other poses.
export function mobSurfaces(actions) {
  const result = new WeakMap();
  const groups = new Map();
  for (const {frames} of Object.values(actions)) {
    const sizes = planSurfaces(frames);
    for (const [i, frame] of frames.entries()) {
      const box = sizes[i];
      result.set(frame, box);
      const group = Math.ceil(box.width / 32) + '/' + Math.ceil(box.height / 32);
      if (!groups.has(group)) groups.set(group, []);
      groups.get(group).push(frame);
    }
  }
  for (const frames of groups.values()) {
    const first = result.get(frames[0]);
    if (frames.every(frame => result.get(frame) === first)) continue;
    const sizes = planSurfaces(frames);
    if (sizes[0] === sizes.at(-1)) frames.forEach(frame => result.set(frame, sizes[0]));
  }
  return result;
}

// Keep one image element per instance and reuse its decoded source across
// instances. A crop clips the original pixels before any facing transform.
export function showSpriteImage(canvas, bitmap, mirror, left, top, crop) {
  if (!bitmap?.src) {
    if (canvas._spriteImage) {
      canvas._spriteImage.remove();
      canvas._spriteImage = null;
      canvas.style.visibility = "";
    }
    return false;
  }
  let image = canvas._spriteImage;
  if (!image) {
    image = canvas._spriteImage = document.createElement("img");
    image.alt = "";
    image.style.cssText = "position:absolute;image-rendering:pixelated;pointer-events:none";
    canvas.after(image);
    canvas.style.visibility = "hidden";
  }
  if (image.src !== bitmap.src) image.src = bitmap.src;
  if (crop) {
    image.style.objectFit = "none";
    image.style.objectPosition = -(crop.sourceX ?? 0) + "px " + -(crop.sourceY ?? 0) + "px";
    image.style.width = crop.width + "px";
    image.style.height = crop.height + "px";
  } else if (image.style.objectFit) {
    image.style.objectFit = image.style.objectPosition = "";
    image.style.width = image.style.height = "";
  }
  image.style.left = left + "px";
  image.style.top = top + "px";
  image.style.transform = mirror ? "scaleX(-1)" : "";
  image.style.opacity = canvas.style.opacity;
  image.style.display = canvas.style.display;
  return true;
}
