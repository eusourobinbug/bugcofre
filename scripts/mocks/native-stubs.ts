// Stubs dos módulos nativos que nsfw.ts importa mas que o teste não executa
// (o modelo TFLite só roda no aparelho). Testamos a lógica pura em volta dele.
const unavailable = () => {
  throw new Error('módulo nativo indisponível em Node');
};

export const Asset = { fromModule: unavailable };
export const ImageManipulator = { manipulate: unavailable };
export const SaveFormat = { JPEG: 'jpeg', PNG: 'png' };
export const loadTensorflowModel = unavailable;
export type TfliteModel = never;
export const createVideoPlayer = unavailable;
export type VideoPlayer = never;
export type VideoThumbnail = never;
