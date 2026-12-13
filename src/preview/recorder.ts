import type { PlayerConfig } from './contracts.js';

export function enableRecorder(config: PlayerConfig, pause: () => void, reload: () => Promise<void>) {
  const segments = config.recordable;
  if (!segments?.length || !navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return;
  const open = document.querySelector<HTMLButtonElement>('#record')!;
  const dialog = document.querySelector<HTMLDialogElement>('#recorder')!;
  const select = dialog.querySelector('select')!;
  const script = dialog.querySelector('p')!;
  const status = dialog.querySelector('output')!;
  const listen = dialog.querySelector('audio')!;
  const record = dialog.querySelector<HTMLButtonElement>('#take')!;
  const accept = dialog.querySelector<HTMLButtonElement>('#accept')!;
  const cancel = dialog.querySelector<HTMLButtonElement>('#cancel')!;
  let recorder: MediaRecorder | undefined;
  let take: Blob | undefined;
  let session = 0;
  function reset() {
    session++;
    recorder?.stream.getTracks().forEach(track => track.stop());
    recorder = undefined;
    take = undefined;
    listen.pause();
    if (listen.src) URL.revokeObjectURL(listen.src);
    listen.removeAttribute('src');
    listen.hidden = accept.disabled = true;
    select.disabled = record.disabled = false;
    record.textContent = 'Start recording';
    script.textContent = segments![select.selectedIndex].text;
    status.textContent = '';
  }
  for (const segment of segments) select.add(new Option(segment.id, segment.id));
  open.hidden = false;
  open.onclick = () => { pause(); reset(); dialog.showModal(); };
  select.onchange = reset;
  dialog.onkeydown = event => event.stopPropagation();
  dialog.oncancel = event => { if (cancel.disabled) event.preventDefault(); };
  dialog.onclose = reset;
  cancel.onclick = () => dialog.close();
  record.onclick = async () => {
    if (recorder?.state === 'recording') {
      record.disabled = true;
      recorder.stop();
      recorder.stream.getTracks().forEach(track => track.stop());
      return;
    }
    reset();
    const current = session;
    select.disabled = record.disabled = true;
    let stream: MediaStream | undefined;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (current !== session || !dialog.open) { stream.getTracks().forEach(track => track.stop()); return; }
      const chunks: Blob[] = [];
      const active = recorder = new MediaRecorder(stream);
      active.ondataavailable = event => chunks.push(event.data);
      active.onerror = () => { if (current === session) { reset(); status.textContent = 'Recording failed. Try again.'; } };
      active.onstop = () => {
        if (current !== session) return;
        active.stream.getTracks().forEach(track => track.stop());
        take = new Blob(chunks, { type: active.mimeType });
        listen.src = URL.createObjectURL(take);
        listen.hidden = record.disabled = select.disabled = false;
        accept.disabled = !take.size;
        record.textContent = 'Retake';
        status.textContent = take.size ? 'Listen before saving.' : 'Empty take. Try again.';
      };
      active.start();
      record.disabled = false;
      record.textContent = 'Stop';
      status.textContent = 'Recording…';
    } catch {
      stream?.getTracks().forEach(track => track.stop());
      if (current === session) { reset(); status.textContent = 'Check microphone access and try again.'; }
    }
  };
  accept.onclick = async () => {
    if (!take) return;
    cancel.disabled = select.disabled = accept.disabled = record.disabled = true;
    listen.pause();
    status.textContent = 'Saving…';
    try {
      const context = new OfflineAudioContext(1, 1, 24000);
      const decoded = await context.decodeAudioData(await take.arrayBuffer());
      const samples = decoded.getChannelData(0);
      const pcm = new DataView(new ArrayBuffer(samples.length * 2));
      samples.forEach((value, i) => pcm.setInt16(i * 2, Math.max(-1, Math.min(1, value)) * 32767, true));
      const response = await fetch('/take/' + encodeURIComponent(select.value), {
        method: 'POST', headers: { 'If-Match': config.source_hash! }, body: pcm.buffer,
      });
      if (!response.ok) throw new Error(await response.text());
      dialog.close();
      await reload();
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : 'Save failed. Try again.';
    } finally {
      cancel.disabled = select.disabled = accept.disabled = record.disabled = false;
    }
  };
}
