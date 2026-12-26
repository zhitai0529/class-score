import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";

type Position = { x?: number; y?: number; r: number };
export function CircleEditor({
  photo,
  target,
  close,
}: {
  photo: Position & { src: string; width: number; height: number };
  target: string;
  close: (value?: Position) => void;
}) {
  const frame = useRef<HTMLDialogElement>(null);
  const viewport = useRef<HTMLDivElement>(null);
  const [size, resize] = useState({ w: 0, h: 0 });
  const [zoom, setZoom] = useState(1);
  const [point, move] = useState<Position>({
    x: photo.x,
    y: photo.y,
    r: photo.r,
  });
  useEffect(() => {
    const d = frame.current!;
    const old = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    if (d.showModal) d.showModal();
    else d.setAttribute("open", "");
    const measure = () =>
      resize({
        w: viewport.current!.clientWidth,
        h: viewport.current!.clientHeight,
      });
    measure();
    const watcher =
      typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    watcher?.observe(viewport.current!);
    window.addEventListener("resize", measure);
    return () => {
      watcher?.disconnect();
      window.removeEventListener("resize", measure);
      document.body.style.overflow = old;
      d.close?.();
    };
  }, []);
  const ratio = photo.width / photo.height;
  const fit = Math.min(size.w, size.h * ratio);
  const width = fit * zoom;
  const limit = Math.max(5, Math.ceil(size.w / Math.max(1, fit)) * 3);
  function magnify(next: number) {
    const box = viewport.current!;
    const center = (offset: number, length: number, view: number) =>
      length > view ? (offset + view / 2) / length : 0.5;
    const x = point.x ?? center(box.scrollLeft, width, size.w);
    const y = point.y ?? center(box.scrollTop, width / ratio, size.h);
    setZoom(next);
    requestAnimationFrame(() => {
      box.scrollLeft = x * fit * next - size.w / 2;
      box.scrollTop = (y * fit * next) / ratio - size.h / 2;
    });
  }
  return createPortal(
    <dialog
      className="circleEditor"
      ref={frame}
      aria-label="全屏圈选"
      onCancel={(e) => {
        e.preventDefault();
        close();
      }}
    >
      <div className="editorTop">
        <button type="button" onClick={() => close()}>
          取消
        </button>
        <span className="editorTitle">请圈出{target}</span>
        <button
          className="finish"
          type="button"
          disabled={point.x == null}
          onClick={() => close(point)}
        >
          保存标记
        </button>
      </div>
      <div className="editorView" ref={viewport}>
        <div
          className="photo"
          style={{ width, margin: "auto" }}
          onClick={(e) => {
            const b = e.currentTarget.getBoundingClientRect();
            move({
              ...point,
              x: (e.clientX - b.left) / b.width,
              y: (e.clientY - b.top) / b.height,
            });
          }}
        >
          <img src={photo.src} draggable={false} alt={"点图圈出" + target} />
          {point.x != null && (
            <div
              style={{
                left: point.x * 100 + "%",
                top: point.y! * 100 + "%",
                width: point.r * 200 + "%",
              }}
            />
          )}
        </div>
      </div>
      <div className="editorTools">
        <small>点图画圈，点错可重新点。放大后可滑动看图。</small>
        <div>
          <button
            type="button"
            disabled={zoom <= 1}
            onClick={() => magnify(Math.max(1, zoom / 1.6))}
          >
            缩小图片
          </button>
          <button type="button" onClick={() => magnify(1)}>
            恢复原图大小
          </button>
          <button
            type="button"
            disabled={zoom >= limit}
            onClick={() => magnify(Math.min(limit, zoom * 1.6))}
          >
            放大图片
          </button>
        </div>
        <div>
          <button
            type="button"
            disabled={point.r <= 0.02}
            onClick={() =>
              move({ ...point, r: Math.max(0.02, point.r - 0.02) })
            }
          >
            缩小圈
          </button>
          <button
            type="button"
            disabled={point.x == null}
            onClick={() => move({ r: point.r })}
          >
            重新画圈
          </button>
          <button
            type="button"
            disabled={point.r >= 0.45}
            onClick={() =>
              move({ ...point, r: Math.min(0.45, point.r + 0.02) })
            }
          >
            放大圈
          </button>
        </div>
      </div>
    </dialog>,
    document.body,
  );
}
