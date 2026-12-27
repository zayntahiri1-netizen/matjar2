"use client";

import React, { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore, DEVICE_ICON } from "@/lib/store";
import { PageBody, PageHead } from "@/components/Page";
import { Badge, Button, Card, EmptyState, Field, Icon, Input, SearchInput, Segmented, Select, TD, TH, TableWrap, cx } from "@/components/ui";
import { download } from "@/lib/download";
import { toCSV } from "@/lib/metrics";
import { staffLabel } from "@/lib/seller";

const ACTIONS = ["create", "update", "delete", "void", "return", "login", "sync"] as const;
const ENTITIES = ["sales", "saleItems", "purchases", "products", "customers", "suppliers", "payments", "expenses", "shifts", "staff", "shops"] as const;

export default function AuditPage() {
  const { t, date, num } = useI18n();
  const { snap, notify, device } = useStore();
  const [q, setQ] = useState("");
  const [action, setAction] = useState<string>("all");
  const [entity, setEntity] = useState<string>("all");
  const [who, setWho] = useState<string>("all");

  const rows = useMemo(() => {
    if (!snap) return [];
    const qq = q.trim().toLowerCase();
    return [...snap.audit]
      .filter((a) => action === "all" || a.action === action)
      .filter((a) => entity === "all" || a.entity === entity)
      .filter((a) => who === "all" || a.staffId === who)
      .filter((a) => !qq || (a.summary ?? "").toLowerCase().includes(qq) || (a.staffName ?? "").toLowerCase().includes(qq) || a.entity.includes(qq))
      .sort((a, b) => (a.at < b.at ? 1 : -1));
  }, [snap, q, action, entity, who]);

  if (!snap) return <div className="grid h-full place-items-center text-sm font-bold text-ink-400">{t("common.loading")}</div>;

  const tone = (a: string) => (a === "delete" || a === "void" ? "rose" : a === "create" ? "mint" : a === "update" ? "amber" : a === "return" ? "indigo" : "teal") as "rose" | "mint" | "amber" | "indigo" | "teal";

  return (
    <div className="flex h-full flex-col">
      <PageHead icon="shield" title={t("audit.title")}
        sub={`${rows.length} ${t("audit.action")} · ${t("status.device")}: ${DEVICE_ICON[device]} ${device}`}
        actions={
          <Button variant="outline" size="sm" icon="download"
            onClick={() => {
              download("tahiro-audit.csv", toCSV([
                ["time", "user", "action", "entity", "entityId", "summary", "device"],
                ...rows.map((r) => [r.at, staffLabel(r.staffName, t("wk.owner")), r.action, r.entity, r.entityId ?? "", r.summary ?? "", r.device ?? ""]),
              ]));
              notify(t("rep.export"));
            }}>{t("rep.export")}</Button>
        } />
      <PageBody>
        <Card className="mb-3 space-y-2 p-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <SearchInput value={q} onChange={setQ} placeholder={`${t("common.search")} · ${t("audit.summary")}`} className="min-w-52 flex-1" />
            <Select className="h-9 w-auto" value={action} onChange={(e) => setAction(e.target.value)}>
              <option value="all">{t("audit.action")}: {t("common.all")}</option>
              {ACTIONS.map((a) => <option key={a} value={a}>{a}</option>)}
            </Select>
            <Select className="h-9 w-auto" value={entity} onChange={(e) => setEntity(e.target.value)}>
              <option value="all">{t("audit.entity")}: {t("common.all")}</option>
              {ENTITIES.map((e) => <option key={e} value={e}>{e}</option>)}
            </Select>
            <Select className="h-9 w-auto" value={who} onChange={(e) => setWho(e.target.value)}>
              <option value="all">{t("audit.user")}: {t("common.all")}</option>
              {snap.staff.map((s) => <option key={s.id} value={s.id}>{staffLabel(s.name, t("wk.owner"))}</option>)}
            </Select>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {(["all", ...ACTIONS] as string[]).map((a) => (
              <button key={a} onClick={() => setAction(a)}
                className={cx("rounded-lg border px-2.5 py-1 text-[11px] font-extrabold transition", action === a ? "border-brand-500 bg-brand-500 text-white" : "border-ink-200 text-ink-500 hover:border-brand-400 dark:border-white/10")}>
                {a === "all" ? t("common.all") : a}
              </button>
            ))}
          </div>
        </Card>

        {rows.length === 0 ? (
          <Card><EmptyState icon="shield" title={t("audit.empty")} hint={t("set.offlineInfo")} /></Card>
        ) : (
          <Card>
            <TableWrap className="max-h-[70vh]">
              <thead>
                <tr><TH>{t("audit.time")}</TH><TH>{t("audit.user")}</TH><TH>{t("audit.action")}</TH><TH>{t("audit.entity")}</TH><TH>{t("audit.summary")}</TH><TH>{t("audit.device")}</TH></tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id} className="transition hover:bg-brand-50/40 dark:hover:bg-white/[0.03]">
                    <TD className="tnum whitespace-nowrap text-[11px] font-bold text-ink-500">{date(r.at, "datetime")}</TD>
                    <TD className="whitespace-nowrap text-[12px] font-extrabold">{staffLabel(r.staffName, t("wk.owner")) || "—"}</TD>
                    <TD><Badge tone={tone(r.action)}>{r.action}</Badge></TD>
                    <TD className="text-[11.5px] font-bold text-ink-500">{r.entity}</TD>
                    <TD className="max-w-md truncate text-[11.5px] font-bold">{r.summary ?? "—"}</TD>
                    <TD className="whitespace-nowrap text-[11px] font-bold text-ink-400">{DEVICE_ICON[r.device ?? ""] ?? "🖥️"} {r.device ?? device}</TD>
                  </tr>
                ))}
              </tbody>
            </TableWrap>
          </Card>
        )}

        <Card className="mt-3 p-3.5">
          <div className="flex items-start gap-2.5">
            <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-brand-50 text-brand-700 dark:bg-brand-500/15 dark:text-brand-300"><Icon name="shield" size={17} /></span>
            <div>
              <p className="text-[13px] font-extrabold">{t("audit.title")} · Audit trail</p>
              <p className="mt-1 text-[11.5px] font-bold leading-relaxed text-ink-500 dark:text-ink-300">
                {t("set.offlineInfo")} · {num(rows.length, 0)} {t("audit.action")}
              </p>
            </div>
          </div>
        </Card>
      </PageBody>
    </div>
  );
}
