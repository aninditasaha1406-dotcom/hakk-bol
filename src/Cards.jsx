import React from "react";

const STATUS_STYLE = {
  paid: { cls: "ok", icon: "✓", title: "Payment received" },
  processing: { cls: "wait", icon: "…", title: "Payment in process" },
  returned_ekyc: { cls: "bad", icon: "!", title: "Payment returned" },
  returned_seeding: { cls: "bad", icon: "!", title: "Payment returned" },
  returned_mismatch: { cls: "bad", icon: "!", title: "Payment returned" },
};

export default function Cards({ cards, callbacks }) {
  if (!cards.length) return null;
  // Show the newest card of each kind so the screen stays short.
  const latest = {};
  for (const c of cards) latest[c.kind] = c;
  const order = ["status", "csc", "callback", "handoff"];
  const shown = order.filter((k) => latest[k]).map((k) => latest[k]);

  return (
    <div className="cards">
      {shown.map((c) => {
        if (c.kind === "status") {
          const s = STATUS_STYLE[c.status];
          return (
            <section key="status" className={`card ${s.cls}`}>
              <div className="card-icon">{s.icon}</div>
              <div>
                <h3>
                  {s.title} {c.demo && <span className="demo-badge">DEMO DATA</span>}
                </h3>
                <p>
                  {c.scheme} · {c.name}
                </p>
                <p className="strong">{c.reason}</p>
                {c.days > 0 && <p className="muted">Sent {c.days} days ago</p>}
              </div>
            </section>
          );
        }
        if (c.kind === "csc")
          return (
            <section key="csc" className="card info">
              <div className="card-icon">⌂</div>
              <div>
                <h3>Nearest CSC</h3>
                <p className="strong">{c.name}</p>
                <p>{c.place}</p>
                <p className="muted">Open 9:00 am to 5:00 pm</p>
              </div>
            </section>
          );
        if (c.kind === "callback")
          return (
            <section key="callback" className="card ok">
              <div className="card-icon">☎</div>
              <div>
                <h3>Callback booked</h3>
                <p>We will call {c.phone} when the money arrives.</p>
                <p className="muted">{callbacks.length} saved on this device</p>
              </div>
            </section>
          );
        return (
          <section key="handoff" className="card handoff">
            <div className="card-icon">☏</div>
            <div>
              <h3>Connecting you to the helpline</h3>
              <dl>
                <dt>Scheme</dt>
                <dd>{c.scheme || "Not identified yet"}</dd>
                <dt>Status</dt>
                <dd>{c.status ? c.status.replace(/_/g, " ") : "Not checked yet"}</dd>
                <dt>Reason</dt>
                <dd>{c.reason}</dd>
                <dt>Language</dt>
                <dd>{c.language}</dd>
              </dl>
              <p className="muted">The agent sees this summary, so you do not repeat yourself.</p>
            </div>
          </section>
        );
      })}
    </div>
  );
}
