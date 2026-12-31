// The host outlives its body. Send the catalog once per scene, including
// arrivals in morph form. A reconnect snapshot is then self-contained.
export function createAvatarCatalog(avatar) {
  const {presentation, ...data} = avatar.data;
  const actions = Object.fromEntries(avatar.children.map(action => [action.attrs.name, action.data]));
  return {data, actions};
}

export function bindAvatarCatalog(root, playerKey, avatar) {
  const avatarCatalog = createAvatarCatalog(avatar);
  return {...root, children: root.children.map(host => {
    if (host.key !== playerKey) return host;
    const body = host.children[0];
    return {...host, data: {...host.data, avatarCatalog},
      children: [body.tag === 'ms-avatar' ? avatarReference(body) : body]};
  })};
}

export function avatarReference(body) {
  return {...body, data: {fromHost: true, presentation: body.data.presentation},
    children: body.children.map(action => ({...action, data: {fromHost: true}}))};
}
