import {readProductInput as readSharedInput} from '../../shared/avatar-presets/product-input.mjs';

export function readProductInput(options) {
  return readSharedInput({...options, useBossSource: true});
}
