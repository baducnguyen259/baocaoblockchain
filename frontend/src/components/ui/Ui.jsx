export function PageIntro({ id, title, description, children }) {
  return (
    <div className="mb-[26px] flex items-end justify-between gap-4 max-[691px]:mb-[17px] max-[691px]:flex-col max-[691px]:items-start max-[691px]:gap-3">
      <div>
        <h1 id={id}>{title}</h1>
        <p className="mt-[7px] max-w-[760px] leading-[1.55] text-muted">{description}</p>
      </div>
      {children}
    </div>
  );
}

const tones = {
  neutral: "bg-soft text-muted",
  good: "bg-tint text-deep",
  bad: "bg-alert text-error"
};

export function Feedback({ id, status, className = "" }) {
  return (
    <p id={id} className={`rounded-[7px] px-3 py-[11px] text-[.91rem] leading-[1.45] wrap-anywhere ${tones[status?.tone] ?? tones.neutral} ${className}`} role="status" hidden={!status}>
      {status?.text}
    </p>
  );
}
