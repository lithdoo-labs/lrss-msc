/** Intern repeated immutable resource records; preserve every catalog value and key order. */
export function catalogSource(catalog, {compact = false} = {}) {
  // In the large base catalog, emit common immutable records through shared
  // constructors. Match the entire ordered shape, preserving variant fields.
  const factories = new Map();
  function record(value, fields) {
    if (!compact) return null;
    const names = fields.split(',');
    const keys = Object.keys(value);
    if (keys.length !== names.length || keys.some((key, i) => key !== names[i])) return null;
    if (!factories.has(fields)) factories.set(fields, 'npcRecord' + factories.size);
    return factories.get(fields) + '(' + Object.values(value).map(encode).join(',') + ')';
  }
  const records=[],indices=new Map();
  const hashes = new Map();
  const encode=value=>{
    if (compact && typeof value === 'string' && value.startsWith('sha256:')) {
      if (!hashes.has(value)) hashes.set(value, hashes.size);
      return 'npcHashes[' + hashes.get(value) + ']';
    }
    if(Array.isArray(value))return '['+value.map(encode).join(',')+']';
    if(value && typeof value==='object'){
      if(typeof value.namespace==='string' && typeof value.key==='string' && typeof value.contentVersion==='string'){
        const text=JSON.stringify(value);let index=indices.get(text);
        if (index === undefined) {
          index = records.length;
          indices.set(text, index);
          const fields = Object.hasOwn(value, 'width')
            ? 'namespace,key,contentVersion,width,height' : 'namespace,key,contentVersion';
          records.push(record(value, fields) ?? text);
        }
        return `resources[${index}]`;
      }
      if (value.resource) {
        const frame = record(value, 'resource,width,height,origin,sourcePath,resolvedPath,sourceDelay,delayProvenance,delayMs');
        if (frame) return frame;
      }
      if (Object.hasOwn(value, 'sourceName')) {
        const label = record(value, 'sourceName,sourceFunc,hideName,fontPolicy,sizePx,color,backgroundAlpha,maxCanvas');
        if (label) return label;
      }
      return '{'+Object.entries(value).map(([key,child])=>JSON.stringify(key)+':'+encode(child)).join(',')+'}';
    }
    return JSON.stringify(value);
  };
  const body=encode(catalog);
  return '/* Generated from verified DR02 plans; edit scripts/permissions.mjs. */\n'
    +'function npcFreezeCatalog(v){if(v&&typeof v==="object"&&!Object.isFrozen(v)){Object.values(v).forEach(npcFreezeCatalog);Object.freeze(v);}return v;}\n'
    +Array.from(factories, ([fields,name]) => `function ${name}(${fields}){return {${fields}};}\n`).join('')
    +(hashes.size ? `const npcHashes=${JSON.stringify([...hashes.keys()])};\n` : '')
    +`const resources=[${records.join(',')}];\nexport const NPC_RENDER_CATALOG = npcFreezeCatalog(${body});\n`;
}
