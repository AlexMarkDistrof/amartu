import { useEffect, useState } from 'react';
import { Image, Rect } from 'react-konva';
import { acquireBoardBitmap } from '../lib/board-assets';

export function BoardImageFigure({
  width,
  height,
  imageId,
  boardId,
  accent,
}: {
  width: number;
  height: number;
  imageId?: string;
  boardId?: string;
  accent?: string;
}) {
  const key = `${boardId}/${imageId}`;
  const [loaded, setLoaded] = useState<{ key: string; bitmap: ImageBitmap }>();
  useEffect(() => {
    if (!boardId || !imageId) return;
    const { pending, release } = acquireBoardBitmap(boardId, imageId);
    let active = true;
    void pending.then(
      (bitmap) => {
        if (active) setLoaded({ key, bitmap });
      },
      () => undefined,
    );
    return () => {
      active = false;
      release();
    };
  }, [boardId, imageId, key]);
  const bitmap = loaded?.key === key ? loaded.bitmap : undefined;
  return (
    <>
      <Rect
        name="board-image-placeholder"
        width={width}
        height={height}
        fill="#e2e8f0"
        visible={!bitmap}
      />
      <Image name="board-raster-image" width={width} height={height} image={bitmap} />
      {accent && (
        <Rect width={width} height={height} stroke={accent} strokeWidth={2} listening={false} />
      )}
    </>
  );
}
