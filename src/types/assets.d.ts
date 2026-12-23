// Modelos .tflite empacotados pelo Metro (ver metro.config.js): require() devolve o id do asset.
declare module '*.webp' {
  const asset: number;
  export default asset;
}

declare module '*.tflite' {
  const asset: number;
  export default asset;
}
