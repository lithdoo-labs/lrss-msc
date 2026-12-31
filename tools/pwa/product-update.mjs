// These labels are compiled into the worker, including its script-free fallback.
export const productShell = {
  routes: [],
  recovery: {
    lang: 'zh-CN', failed: '游戏暂时无法启动。请检查网络或打开已验证版本。',
    retry: '重试', local: '打开已验证版本', repair: '联网修复',
    trial: '更新已下载，等待验证。', runTrial: '试运行更新',
    restart: '请关闭此游戏的所有窗口，联网后重新打开。',
  },
};

// Embedded in both launch pages. This subscription outlives the startup screen.
// A normal local navigation never downloads or activates a candidate on its own.
export function watchProductUpdates() {
  const api = window.loomrealmPwa;
  const text = (en, zh) => /^zh/i.test(navigator.language) ? zh : en;
  const bar = document.createElement('aside');
  bar.id = 'product-update';
  bar.hidden = true;
  bar.style.cssText = 'position:fixed;top:max(8px, env(safe-area-inset-top));left:50%;transform:translateX(-50%);' +
    'width:max-content;max-width:calc(100% - 24px);box-sizing:border-box;padding:6px 10px;border-radius:10px;' +
    'background:#102b45;color:white;font:14px/1.4 system-ui;box-shadow:0 4px 18px #00182b55;z-index:2147483646';
  const message = document.createElement('span');
  message.setAttribute('role', 'status');
  bar.append(message);
  function button(name, click) {
    const control = document.createElement('button');
    control.type = 'button';
    control.dataset.action = name;
    control.style.cssText = 'margin-inline-start:8px;border-radius:7px;border:0;min-height:34px;padding:4px 10px;color:#102b45;background:#dff4ff;font:inherit;cursor:pointer';
    control.addEventListener('click', click);
    bar.append(control);
    return control;
  }
  let checked = false, dismissed;
  // Failure details are delivered through the subscription. Keep the running
  // game and allow the player to retry without a forced navigation.
  const run = action => api[action]().catch(() => {});
  const apply = button('update', () => run(apply.dataset.method));
  const later = button('later', () => {
    dismissed = api.getState().update?.release;
    bar.hidden = true;
  });
  later.textContent = text('Later', '稍后');
  document.body.append(bar);

  api.subscribe(({phase, mode, activity, update, progress, failure}) => {
    if (phase === 'starting') {
      checked = false;
      bar.hidden = true;
      return;
    }
    if (!checked && mode === 'local' && phase === 'ready' && activity === 'idle' && navigator.onLine) {
      checked = true;
      run('checkForUpdate');
      return;
    }
    if (phase === 'confirmation-failed') {
      message.textContent = text('Offline verification failed. Reopen online.', '离线确认失败，请联网重开。');
      apply.hidden = true;
      bar.hidden = false;
      return;
    }
    bar.hidden = !update || update.release === dismissed || !['ready','confirmed'].includes(phase);
    if (bar.hidden) return;
    const waiting = update.status === 'waiting-for-close';
    const fetched = update.status === 'downloaded';
    apply.hidden = waiting;
    apply.disabled = activity !== 'idle';
    apply.dataset.method = fetched ? 'activateUpdate' : 'downloadUpdate';
    apply.textContent = fetched ? text('Apply update', '应用更新') : text('Download', '下载更新');
    if (waiting) {
      message.textContent = text('Close all game windows and reopen.', '请关闭此游戏的所有窗口后重开。');
    } else if (activity === 'downloading') {
      message.textContent = text('Verifying update', '正在校验更新') +
        (progress?.total ? ' ' + progress.completed + '/' + progress.total : '…');
    } else if (failure && ['downloading', 'activating'].includes(failure.operation)) {
      message.textContent = failure.code === 'quota'
        ? text('Free up space to retry.', '请释放空间后重试。')
        : text('Update failed. Current version retained.', '更新失败，当前版本可继续使用。');
      apply.textContent = text('Retry', '重试更新');
    } else {
      message.textContent = fetched ? text('Update downloaded', '更新已下载') : text('Update available', '有可用更新');
    }
  });
}
