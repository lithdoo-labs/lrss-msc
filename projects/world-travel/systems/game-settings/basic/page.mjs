const choices = ['game-setting', 'map-router'];

export function basicPage() {
  let selected = choices[0];
  return {
    tag: 'wt-basic-menu',
    data: {selected},
    onInput({action, button, repeat}, emit) {
      if (action !== 'down' || repeat) return;
      if (button === 'east') return {key: 'cancel'};
      if (button === 'south') return {key: selected};
      if (button !== 'left' && button !== 'right') return;
      const next = button === 'left' ? choices[0] : choices[1];
      if (selected === next) return;
      selected = next;
      emit('basic.selected', {selected});
    },
    onEvent({name, data}) {
      if (name === 'settings.cancel') return {key: 'cancel'};
      if (name === 'basic.choose' && choices.includes(data?.key)) return {key: data.key};
    },
  };
}
