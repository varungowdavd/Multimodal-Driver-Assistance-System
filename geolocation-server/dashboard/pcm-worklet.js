class PcmCapture extends AudioWorkletProcessor {
  process(inputs, outputs) {
    const input = inputs[0]?.[0];
    if (input?.length) this.port.postMessage(new Float32Array(input));
    // Explicitly silent output; do not play captured audio.
    for (const channel of outputs[0] || []) channel.fill(0);
    return true;
  }
}
registerProcessor('pcm-capture', PcmCapture);
