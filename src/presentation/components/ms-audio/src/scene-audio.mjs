// Worker-side render descriptions. Scene identity and routing belong to the host.
function player(key, group, data, attrs = {}) {
  if (!key || !group) throw new TypeError('Audio players require a key and group');
  return {key, tag: 'ms-audio', attrs: {group, ...attrs}, data, children: []};
}

export function trackPlayer({key, group = 'bgm', track, loop = true, followScene = group === 'bgm'}) {
  if (!track) throw new TypeError('Missing audio track');
  return player(key, group, followScene ? {track, followScene} : {track}, {loop: String(loop)});
}

export function clipPlayer({key, group, clips, maxVoices}) {
  if (!clips || (maxVoices !== undefined && !(Number.isSafeInteger(maxVoices) && maxVoices > 0)))
    throw new TypeError('Invalid audio clips or voice limit');
  return player(key, group, maxVoices === undefined ? {clips} : {clips, maxVoices});
}

export function audioMixer({key = 'audio:mixer', volume = 1, groups, children}) {
  const keys = new Set([key]);
  for (const child of children) {
    if (child.tag !== 'ms-audio' || keys.has(child.key)) throw new TypeError('Invalid or duplicate audio player');
    keys.add(child.key);
  }
  return {key, tag: 'ms-audio-mixer', attrs: {}, data: groups ? {volume, groups} : {volume}, children};
}
