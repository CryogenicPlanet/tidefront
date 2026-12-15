import { expect, test } from "bun:test";
import { reliefAtlas } from "../../src/client/render/chart-room/terrain-rays";

test("terrain rays only see revealed tiles and update one region after upload", () => {
  const uploads: number[][] = [];
  const field = reliefAtlas(
    {
      copyTextureToTexture(_src, _dst, box) {
        if (box) uploads.push([box.min.x, box.min.y, box.max.x, box.max.y]);
      },
    },
    8,
    4,
    2,
  );
  const data = field.texture.image.data;
  if (!data) throw Error("Expected a populated relief texture");
  expect(data.every((v) => v === 0)).toBe(true);
  const heights = new Float32Array(9 * 9).fill(1);
  heights[2 * 9 + 2] = 1.5;
  heights[4] = -1;
  heights[6] = 6;
  field.write(0, -2, heights);
  field.commit();
  expect(uploads).toEqual([]);
  const start = 4 * 16 + 8;
  expect(Array.from(data.slice(start, start + 5))).toEqual([64, 64, 0, 255, 0]);
  expect(data[start + 17]).toBe(96);
  field.texture.onUpdate?.(field.texture);
  field.write(0, -2, undefined);
  field.commit();
  expect(uploads).toEqual([[8, 4, 12, 8]]);
  expect(data.every((v) => v === 0)).toBe(true);
});
