/** Envia os quadros fora da página, para não disputar tempo com a animação. */
let socket: WebSocket | undefined;
let waiting: ArrayBuffer | undefined;

function connect(): void {
  socket = new WebSocket(`ws://${self.location.host}/v1/tf/video`);
  socket.binaryType = "arraybuffer";
  socket.onclose = () => setTimeout(connect, 1_000);
}

function send(): void {
  if (!waiting) return;
  if (socket?.readyState === WebSocket.OPEN && socket.bufferedAmount === 0) {
    socket.send(waiting);
    waiting = undefined;
  } else setTimeout(send, 3);
}

self.onmessage = (event: MessageEvent<ArrayBuffer>) => {
  // Só o quadro mais novo interessa: um atrasado é trocado, nunca enfileirado.
  const idle = waiting === undefined;
  waiting = event.data;
  if (idle) send();
};
connect();
