export function defineBasicMenu(tag, channel, right) {
  return {tag, channel, choices: [{key: 'avatar-setting', label: '角色配置'}, right]};
}

export function basicPage({tag, choices}) {
  const [left, right] = choices;
  let selected = left.key;
  return {
    tag,
    data: {selected},
    onInput({action, button, repeat}, emit) {
      if (action !== 'down' || repeat) return;
      if (button === 'east') return {key: 'cancel'};
      if (button === 'south') return {key: selected};
      if (button !== 'left' && button !== 'right') return;
      const next = button === 'left' ? left.key : right.key;
      if (selected === next) return;
      selected = next;
      emit('basic.selected', {selected});
    },
    onEvent({name, data}) {
      if (name === 'settings.cancel') return {key: 'cancel'};
      if (name === 'basic.choose' && (data?.key === left.key || data?.key === right.key)) return {key: data.key};
    },
  };
}
