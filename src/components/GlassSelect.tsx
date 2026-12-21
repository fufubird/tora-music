import { memo, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown } from "lucide-react";

export type GlassOption = { value: string; label: string };

function GlassSelect({
  value,
  options,
  onChange,
  disabled,
  className,
  ariaLabel,
}: {
  value: string;
  options: GlassOption[];
  onChange: (value: string) => void;
  disabled?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [rect, setRect] = useState({ left: 0, top: 0, width: 0 });
  const btnRef = useRef<HTMLButtonElement | null>(null);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const selected = options.find((o) => o.value === value);
  const selectedIndex = Math.max(0, options.findIndex((o) => o.value === value));

  const openMenu = (startIndex?: number) => {
    if (disabled || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const estH = Math.min(options.length * 36 + 14, 280);
    const spaceBelow = window.innerHeight - r.bottom;
    const up = spaceBelow < estH + 12 && r.top > spaceBelow;
    setRect({
      left: r.left,
      top: up ? Math.max(8, r.top - estH - 6) : Math.min(window.innerHeight - estH - 8, r.bottom + 6),
      width: r.width,
    });
    setActiveIndex(typeof startIndex === "number" ? startIndex : selectedIndex);
    setOpen(true);
  };

  const choose = (idx: number) => {
    const opt = options[idx];
    if (!opt) return;
    onChange(opt.value);
    setOpen(false);
    btnRef.current?.focus();
  };

  const onMenuKey = (e: React.KeyboardEvent) => {
    if (!open) {
      if (["ArrowDown", "ArrowUp", "Enter", " "].includes(e.key)) {
        e.preventDefault();
        openMenu(e.key === "ArrowUp" ? options.length - 1 : undefined);
      }
      return;
    }
    const len = options.length;
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((i) => (i + 1 + len) % len);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((i) => (i - 1 + len) % len);
    } else if (e.key === "Home") {
      e.preventDefault();
      setActiveIndex(0);
    } else if (e.key === "End") {
      e.preventDefault();
      setActiveIndex(len - 1);
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      choose(activeIndex >= 0 ? activeIndex : selectedIndex);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
      btnRef.current?.focus();
    } else if (e.key === "Tab") {
      setOpen(false);
    }
  };

  useEffect(() => {
    if (!open || activeIndex < 0) return;
    optionRefs.current[activeIndex]?.scrollIntoView({ block: "nearest" });
  }, [open, activeIndex]);

  useEffect(() => {
    if (!open) return;
    const onDoc = (e: MouseEvent) => {
      const t = e.target as Node;
      if (btnRef.current?.contains(t)) return;
      if (menuRef.current?.contains(t)) return;
      setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    const close = () => setOpen(false);
    window.addEventListener("mousedown", onDoc, true);
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    window.addEventListener("scroll", close, true);
    return () => {
      window.removeEventListener("mousedown", onDoc, true);
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
      window.removeEventListener("scroll", close, true);
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        ref={btnRef}
        className={"glass-select" + (open ? " open" : "") + (className ? " " + className : "")}
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={ariaLabel}
        onClick={() => (open ? setOpen(false) : openMenu())}
        onKeyDown={onMenuKey}
      >
        <span>{selected?.label ?? value}</span>
        <ChevronDown size={15} />
      </button>
      {open &&
        createPortal(
          <div
            className="glass-select-menu"
            ref={menuRef}
            role="listbox"
            style={{ left: rect.left, top: rect.top, width: Math.max(rect.width, 170) }}
            onClick={(e) => e.stopPropagation()}
            onKeyDown={onMenuKey}
          >
            {options.map((o, idx) => (
              <button
                type="button"
                role="option"
                aria-selected={o.value === value}
                tabIndex={-1}
                ref={(el) => {
                  optionRefs.current[idx] = el;
                }}
                key={o.value}
                className={
                  "glass-select-option" +
                  (o.value === value ? " on" : "") +
                  (idx === activeIndex ? " active" : "")
                }
                onMouseEnter={() => setActiveIndex(idx)}
                onClick={() => choose(idx)}
              >
                <span>{o.label}</span>
                {o.value === value && <Check size={14} />}
              </button>
            ))}
          </div>,
          document.body,
        )}
    </>
  );
}

export default memo(GlassSelect);
