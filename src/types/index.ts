export interface CanvasObject {
  id: string;
  type:
    | 'sticky'
    | 'shape'
    | 'text'
    | 'arrow'
    | 'pen'
    | 'rect'
    | 'circle'
    | 'triangle'
    | 'diamond'
    | 'checkbox'
    | 'frame';
  x: number;
  y: number;
  width: number;
  height: number;
  text?: string;
  color: string;
  zIndex: number;
  points?: number[];
  startObjectId?: string;
  endObjectId?: string;
  rotation?: number;
  isBold?: boolean;
  align?: 'left' | 'center' | 'right';
  isTransparent?: boolean;
  strokeColor?: string;
  strokeWidth?: number;
  opacity?: number;
  fontSize?: number;
  isLocked?: boolean;
  checked?: boolean;
  fontFamily?: string;
  tags?: string[];
  comments?: string[];
  textColor?: string;
}
