declare module 'utif' {
  interface IFD { width: number; height: number; [k: string]: unknown }
  const U: { decode(b: ArrayBuffer): IFD[]; decodeImage(b: ArrayBuffer, ifd: IFD): void; toRGBA8(ifd: IFD): Uint8Array }
  export default U
}
