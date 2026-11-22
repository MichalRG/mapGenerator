export type DetailScale = 2 | 4;

export interface DetailArea {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface DetailOf extends DetailArea {
  parentTitle: string;
  scale: DetailScale;
}
