// Serviço Android falso: registra o que o app pediu.
export const __service = { calls: [] as string[], running: false };

export default {
  start(text: string) {
    __service.calls.push(`start:${text}`);
    __service.running = true;
    return true;
  },
  update(text: string) {
    __service.calls.push(`update:${text}`);
  },
  stop() {
    __service.calls.push('stop');
    __service.running = false;
  },
};
