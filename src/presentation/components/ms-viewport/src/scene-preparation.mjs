import { preflightRenderResources } from "../../../rendering/render-preparation.mjs";
import { reserveNpcTasks,releaseNpcTasks } from '../../ms-npc/src/admission.mjs';
// Participants may return fresh declarations, or reuse a declaration whose
// dimensions changed. Cache the string only while every contract field agrees.
const contractKeys = new WeakMap();
function contractKey(declared) {
  const ref = declared.resource, cached = contractKeys.get(declared);
  if (cached && ref && cached.namespace === ref.namespace && cached.name === ref.key &&
      cached.version === ref.contentVersion && cached.width === declared.width &&
      cached.height === declared.height && cached.exact === declared.exactSize &&
      cached.min === declared.minSize && cached.mime === declared.mime) return cached.key;
  if (!ref || !Number.isSafeInteger(declared.width) || declared.width < 1 ||
      !Number.isSafeInteger(declared.height) || declared.height < 1) throw new TypeError("invalid scene image declaration");
  const key = `${ref.namespace}\0${ref.key}\0${ref.contentVersion}\0${declared.width}\0${declared.height}\0${declared.exactSize !== false}\0${declared.minSize === true}\0${declared.mime ?? ""}`;
  contractKeys.set(declared, {key, namespace: ref.namespace, name: ref.key, version: ref.contentVersion,
    width: declared.width, height: declared.height, exact: declared.exactSize, min: declared.minSize, mime: declared.mime});
  return key;
}

// A frozen list alone does not guarantee that the dimensions and resource
// references inside it are immutable. Mutable declarations stay on the live path.
const stableLists = new WeakSet();
function stableResources(list) {
  if (stableLists.has(list)) return true;
  if (!Object.isFrozen(list) || !list.every(d => Object.isFrozen(d) && Object.isFrozen(d.resource))) return false;
  stableLists.add(list);
  return true;
}

// Keep the stricter PNG contract in either insertion order. Transient
// effects covered by the static manifest need no new copy of its map.
function addContract(target, key, declared, shared) {
  if (target.has(key) || (!declared.mime && target.has(key + 'image/png'))) return target;
  if (target === shared) target = new Map(shared);
  if (declared.mime === 'image/png') target.delete(key.slice(0, -declared.mime.length));
  target.set(key, declared);
  return target;
}

function addContracts(target, list, shared) {
  for (const d of list) target = addContract(target, contractKey(d), d, shared);
  return target;
}

// Count immutable lists, not nodes. A burst of sprites using an admitted page
// changes its count without rebuilding the scene map or touching its leases.
function updateLists(index, lists) {
  let changed = false;
  for (const list of lists) if (!index.lists.has(list)) {
    for (const declared of list) {
      const key = contractKey(declared), page = index.pages.get(key);
      if (page) page.count++;
      else {
        index.pages.set(key, {declared, count:1});
        changed = true;
      }
    }
  }
  for (const list of index.lists) if (!lists.has(list)) {
    for (const declared of list) {
      const key = contractKey(declared);
      if (--index.pages.get(key).count === 0) {
        index.pages.delete(key);
        changed = true;
      }
    }
  }
  index.lists = lists;
  if (changed) {
    // Keep both counts so releasing the PNG owner restores any generic lease.
    const entries = new Map();
    index.pages.forEach(({declared}, key) => addContract(entries, key, declared));
    index.entries = entries;
  }
  return index.entries;
}

/** Renderer-local barrier. The projector inserts a complete domain synchronously.
 * MutationObserver sees that final tree before paint; it is not a network-idle heuristic.
 * Independent preparation domains must be published before their consuming scene.
 */
export class ScenePreparation {
  constructor(host, show) {
    this.host = host;
    this.show = show;
    this.root = null;
    this.generation = 0;
    this.leases = new Map();
    this.state = "loading";
    this.pending = 0;
    this.error = null;
    this.timer = null;
    this.waitSerial = 0;
    this.scheduled = false;
    this.observer = null;
    this.changed = (event) => {
      if (!this.waitingForLeases() || event?.target?._state !== "ready") this.schedule();
    };
  }

  waitingForLeases() {
    return this.state === "loading" && this.pending > 0 && this.host.firstElementChild === this.root;
  }

  connect() {
    if (this.observer) return;
    // setAttribute emits records even when an animation rewrites the same state.
    // Only an actual preparation-state change needs another scene-wide check.
    this.observer = new MutationObserver((records) => {
      if (records.some((record) => {
        if (record.type !== "attributes") return true;
        const state = record.target.getAttribute(record.attributeName);
        return record.oldValue !== state && !(state === "ready" && this.waitingForLeases());
      })) this.schedule();
    });
    this.observer.observe(this.host.ownerDocument.body, { childList: true, subtree: true,
      attributes: true, attributeOldValue: true, attributeFilter: ["data-render-state", "data-resource-state"] });
    this.host.addEventListener("ms-render-progress", this.changed);
    this.schedule();
  }

  disconnect() {
    this.observer?.disconnect(); this.observer = null;
    this.host.removeEventListener("ms-render-progress", this.changed);
    this.reset(null);
  }

  reset(root) {
    if(this.npcClient)releaseNpcTasks(this.npcClient,this);
    this.npcClient=null;this.npcTask=null;
    clearTimeout(this.timer);
    this.timer = null;
    this.generation++;
    this.token = Object.freeze({ owner: this, generation: this.generation });
    for (const { lease } of this.leases.values()) lease.release();
    this.leases.clear();
    this.root = root;
    this.staticContracts = null;
    this.leasedContracts = null;
    this.admission = null;
    this.state = "loading";
    this.error = null;
    this.pending = 0;
    this.show("loading", {restart:true});
    if (root) {
      const generation = this.generation, waitSerial = ++this.waitSerial;
      this.timer = setTimeout(() => {
        if (generation === this.generation && waitSerial === this.waitSerial && this.host.firstElementChild === root && this.state === "loading") this.fail("Scene preparation timed out");
      }, this.host.getRenderResourceService().config.prepareTimeoutMs);
    }
  }

  schedule() {
    if (this.scheduled) return;
    this.scheduled = true;
    queueMicrotask(() => {
      this.scheduled = false;
      if (this.host.isConnected && this.host._context?.resources) {
        try { this.check(); } catch (error) { this.fail(error.message); }
      }
    });
  }

  ownedParticipants() {
    const nodes = [];
    if (!this.root) return nodes;
    if (typeof this.root.getRenderPreparation === "function") nodes.push(this.root);
    for (const node of this.root.querySelectorAll("*")) {
      if (typeof node.getRenderPreparation === "function") nodes.push(node);
    }
    return nodes;
  }

  participants() {
    const nodes = this.ownedParticipants();
    // Same client is the capability boundary, not a page-wide singleton.
    for (const node of this.host.ownerDocument.querySelectorAll("ms-skill-resources")) {
      if (node._context?.resources === this.host._context.resources &&
          typeof node.getRenderPreparation === "function" && !nodes.includes(node)) nodes.push(node);
    }
    return nodes;
  }

  collectContracts(snapshots) {
    const lists = new Set(), live = [];
    for (const {resources} of snapshots) {
      if (!resources.length) continue;
      if (stableResources(resources)) lists.add(resources);
      else live.push(resources);
    }
    const index = this.staticContracts ??= {lists:new Set(), pages:new Map(), entries:new Map()};
    let shared;
    try { shared = updateLists(index, lists); }
    catch (error) {
      this.staticContracts = null;
      throw error;
    }
    let wanted = shared;
    for (const list of live) wanted = addContracts(wanted, list, shared);
    return wanted;
  }

  // A live player can replace its body or effects without replacing the map.
  // Only declarations owned exclusively by these views may finish locally.
  localWait(participants, snapshots) {
    const blocking = this.pending ? new Map() : null;
    for (let i = 0; i < snapshots.length; i++) {
      const node = participants[i];
      const kind = node?.localName;
      if (kind === 'ms-effect' || kind === 'ms-skill-resources' ||
          ((kind === 'ms-avatar' || kind === 'ms-morph') && node.parentElement?.localName === 'ms-world-item') ||
          (kind === 'ms-world-item' && snapshots[i].avatarCatalog === true)) continue;
      if (snapshots[i].state !== 'ready') return false;
      if (blocking) addContracts(blocking, snapshots[i].resources);
    }
    if (!blocking) return true;
    for (const key of blocking.keys()) {
      const record = this.leases.get(key) ?? this.leases.get(key + 'image/png');
      if (!record?.ready) return false;
    }
    return true;
  }

  check() {
    const root = this.host.firstElementChild;
    if (root !== this.root) this.reset(root);
    if (!root) return;
    if (this.state === "error") { this.suspend(); return; }
    if (root.localName !== "ms-scene-view") { this.fail("Missing scene root"); return; }
    const generation = this.generation;
    const service = this.host.getRenderResourceService();
    const participants = this.participants();
    if (!participants.length) return;
    const snapshots = participants.map((node) => node.getRenderPreparation());
    const npcTasks = [];
    for (const snapshot of snapshots) if (snapshot.tasks) npcTasks.push(...snapshot.tasks);
    npcTasks.push(...(this.host.getNpcSourceTask?.() ?? []));
    this.npcClient=service.client;
    this.npcTask=reserveNpcTasks(service.client,this,npcTasks,root._data?.mapId);
    snapshots.push({state:'ready',resources:this.npcTask.resources});
    const budget = service.config.maxDecodedBytes;
    // Effects and damage numbers often refer only to pages already held by
    // the scene. Reuse admission only for the exact same set of contracts.
    const wanted = this.collectContracts(snapshots);
    const same = wanted === this.leasedContracts && this.admittedBudget === budget;
    let unchanged = this.admission && this.admittedBudget === budget && wanted.size === this.leases.size;
    if (!same && unchanged) for (const key of wanted.keys()) {
      if (!this.leases.has(key)) { unchanged = false; break; }
    }
    if (!unchanged) {
      this.admission = preflightRenderResources(wanted.values(), budget);
      this.admittedBudget = budget;
    }
    let ready = true;
    for (const snapshot of snapshots) {
      if (["invalid", "failed", "error", "stale"].includes(snapshot.state)) { this.fail(snapshot.error ?? "Scene resource failed"); return; }
      if (snapshot.state !== "ready") ready = false;
    }
    if (!unchanged) this.replaceLeases(wanted, service, root, generation);
    this.leasedContracts = wanted;
    if (this.pending) for (const record of this.leases.values()) {
      if (record.error) { this.fail(record.error); return; }
    }
    if (ready && this.pending === 0) {
      clearTimeout(this.timer); this.timer = null; this.waitSerial++;
      this.state = "ready";
      this.show("ready");
    } else if (this.state === "ready") {
      if (this.localWait(participants, snapshots)) {
        // Retain the normal deadline even when the rest of the scene is playable.
        if (!this.timer) {
          const serial = ++this.waitSerial;
          this.timer = setTimeout(() => {
            if (this.generation === generation && serial === this.waitSerial &&
                this.host.firstElementChild === root) this.fail('Local rendering timed out');
          }, service.config.prepareTimeoutMs);
        }
        return;
      }
      clearTimeout(this.timer);
      this.state = "loading"; this.show("loading");
      const attempt = this.generation, waitSerial = ++this.waitSerial;
      this.timer = setTimeout(() => { if (attempt === this.generation && waitSerial === this.waitSerial && this.host.firstElementChild === root && this.state === "loading") this.fail("Scene preparation timed out"); }, service.config.prepareTimeoutMs);
    }
  }

  replaceLeases(wanted, service, root, generation) {
    this.leasedContracts = null;
    for (const [key, declared] of wanted) {
      if (this.leases.has(key)) continue;
      const ref = declared.resource;
      const lease = service.acquire(ref, { width: declared.width, height: declared.height,
        exactSize: declared.exactSize !== false, minSize: declared.minSize === true, mime: declared.mime });
      const record = { lease, ready: false };
      this.leases.set(key, record);
      lease.ready.then(() => {
        if (this.generation !== generation || this.leases.get(key) !== record || this.host.firstElementChild !== root) return;
        // Structural changes and failures still invalidate immediately. The last
        // success re-reads all participant states and declarations before reveal.
        record.ready = true;
        if (--this.pending === 0) this.schedule();
      }, (error) => {
        if (this.generation !== generation || this.leases.get(key) !== record || this.host.firstElementChild !== root) return;
        record.error = error.message; this.schedule();
      });
    }
    for (const [key, record] of this.leases) if (!wanted.has(key)) {
      record.lease.release(); this.leases.delete(key);
    }
    this.pending = 0;
    for (const record of this.leases.values()) if (!record.ready) this.pending++;
  }

  suspend() {
    for (const node of this.ownedParticipants()) if (node._renderSuspension !== this.token) {
      node.cancelRenderPreparation?.({ suspend: true, token: this.token });
    }
  }

  fail(message) {
    if (this.state === "error") return;
    clearTimeout(this.timer); this.timer = null; this.waitSerial++;
    this.state = "error";
    this.error = message;
    this.suspend();
    if(this.npcClient)releaseNpcTasks(this.npcClient,this);
    for (const { lease } of this.leases.values()) lease.release();
    this.leases.clear();
    this.show("error");
  }

  retry() {
    if (this.state !== "error" || this.host.firstElementChild !== this.root) { this.schedule(); return; }
    const owned = this.ownedParticipants();
    const independent = this.participants().filter((node) => !owned.includes(node));
    this.reset(this.host.firstElementChild);
    for (const node of owned) node.retryRenderPreparation?.({ token: this.token });
    for (const node of independent) if (["error", "failed"].includes(node.getRenderPreparation().state)) node.retryRenderPreparation?.();
    this.schedule();
  }

  diagnostics() {
    return { state: this.state, generation: this.generation, pending: this.pending,
      retained: this.leases.size, error: this.error, admission: this.admission ?? null,
      npcTask:this.npcTask?{id:'npc-resources',images:this.npcTask.images,bytes:this.npcTask.bytes}:null };
  }
}
