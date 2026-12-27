"use client";

/**
 * The shop's departments (product categories): add, rename, change emoji and colour, delete.
 * Deleting a department that still has products first moves them to another one (or to none).
 * The open items' department ("أصناف حرّة") is made by the app and stays as it is.
 * DepartmentSelect is the department field used by the product form and the purchase form,
 * with "+ new department" at the end of its list.
 */
import React, { useMemo, useState } from "react";
import { useI18n } from "@/lib/i18n";
import { uid, useStore } from "@/lib/store";
import { isOpenCategory } from "@/lib/metrics";
import { departmentNameProblem, sortedDepartments } from "@/lib/departments";
import { MIXED_DEPARTMENTS, type Category } from "@/lib/types";
import { Badge, Button, EmptyState, Field, Icon, IconButton, Input, Modal, Select, cx } from "./ui";

export const DEPT_EMOJIS = [
  "🛒", "🥛", "🧀", "🥖", "🥩", "🐟", "🍗", "🥚", "🍎", "🥦", "🌾", "🍚", "🫒", "🧂", "🍬", "🍫", "🥤", "💧", "☕", "🍵",
  "🧴", "🧼", "🧻", "🪥", "💊", "👶", "🐾", "🔌", "📱", "👕", "👟", "🧵", "📚", "🖊️", "🔧", "🧱", "💐", "🎁", "🚬", "📦",
];
export const DEPT_COLORS = ["#0ea5a4", "#0ea5e9", "#6366f1", "#8b5cf6", "#ec4899", "#f43f5e", "#f59e0b", "#84cc16", "#16a34a", "#64748b", "#92400e", "#0f172a"];

const NEW = "__new__";

/** The name shown for a department id: its name, "mixed", the open items, or "—". */
export function useDepartmentName() {
  const { t } = useI18n();
  const { snap } = useStore();
  return (id: string | null | undefined) => {
    if (id === MIXED_DEPARTMENTS) return t("dept.mixed");
    if (!id) return t("dept.none");
    const c = snap?.categories.find((x) => x.id === id);
    if (isOpenCategory(id)) return t("dept.open");
    return c ? `${c.emoji} ${c.name}` : t("dept.none");
  };
}

/** May the person at this device change departments (the owner, or a worker allowed to manage the stock)? */
export function useCanEditDepartments() {
  const { isOwner, can } = useStore();
  return isOwner || can("canManageStock");
}

export function DepartmentSelect({ value, onChange, mixed, none, placeholder, className, size }: {
  value: string;
  onChange: (id: string) => void;
  /** offer "mixed: each line its own department" (purchase invoices) */
  mixed?: boolean;
  /** offer "no department" */
  none?: boolean;
  /** an empty first choice ("— choose —") */
  placeholder?: string;
  className?: string;
  size?: "sm";
}) {
  const { t, lang } = useI18n();
  const { snap } = useStore();
  const canEdit = useCanEditDepartments();
  const [adding, setAdding] = useState(false);
  const cats = useMemo(() => sortedDepartments(snap?.categories ?? [], lang), [snap?.categories, lang]);
  return (
    <>
      <Select value={value} className={cx(size === "sm" && "h-8 py-0 text-[11px]", className)}
        onChange={(e) => { if (e.target.value === NEW) setAdding(true); else onChange(e.target.value); }}>
        {placeholder !== undefined ? <option value="">{placeholder}</option> : null}
        {none ? <option value="">{t("dept.none")}</option> : null}
        {mixed ? <option value={MIXED_DEPARTMENTS}>{t("dept.mixedOption")}</option> : null}
        {cats.map((c) => <option key={c.id} value={c.id}>{isOpenCategory(c.id) ? `💵 ${t("dept.open")}` : `${c.emoji} ${c.name}`}</option>)}
        {canEdit ? <option value={NEW}>＋ {t("dept.new")}</option> : null}
      </Select>
      {adding ? <DepartmentEditor onClose={() => setAdding(false)} onSaved={(id) => { setAdding(false); onChange(id); }} /> : null}
    </>
  );
}

/** Add or change one department. */
export function DepartmentEditor({ dept, onClose, onSaved }: { dept?: Category; onClose: () => void; onSaved?: (id: string) => void }) {
  const { t } = useI18n();
  const { snap, upsert, notify } = useStore();
  const [name, setName] = useState(dept?.name ?? "");
  const [emoji, setEmoji] = useState(dept?.emoji ?? "🛒");
  const [color, setColor] = useState(dept?.color ?? DEPT_COLORS[0]);
  if (!snap) return null;
  const problem = departmentNameProblem(name, snap.categories, dept?.id);
  const save = () => {
    if (problem) return;
    const id = dept?.id ?? uid("cat");
    upsert("categories", { ...(dept ?? {}), id, shopId: dept?.shopId ?? snap.shop.id, name: name.trim(), emoji, color } as unknown as Record<string, unknown>,
      `${dept ? "تعديل" : "إضافة"} قسم: ${name.trim()}`);
    notify(t(dept ? "set.saved" : "dept.added", { name: name.trim() }));
    onSaved?.(id);
  };
  return (
    <Modal open onClose={onClose} size="sm" icon="layers" title={dept ? `${t("common.edit")} · ${dept.name}` : t("dept.new")}
      footer={<Button block icon="check" disabled={Boolean(problem)} onClick={save}>{dept ? t("common.save") : t("dept.add")}</Button>}>
      <div className="space-y-3">
        <Field label={t("dept.name")} required hint={name && problem ? t(problem) : t("dept.nameHint")}>
          <div className="flex items-center gap-2">
            <span className="grid size-10 shrink-0 place-items-center rounded-xl text-xl" style={{ background: `${color}22` }}>{emoji}</span>
            <Input value={name} autoFocus placeholder={t("dept.namePh")} onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(); } }} />
          </div>
        </Field>
        <div className="grid grid-cols-8 gap-1.5 sm:grid-cols-10">
          {DEPT_EMOJIS.map((e) => (
            <button key={e} type="button" onClick={() => setEmoji(e)} aria-label={e}
              className={cx("grid aspect-square place-items-center rounded-lg border text-lg transition", emoji === e ? "border-brand-500 bg-brand-50 dark:bg-brand-500/15" : "border-ink-200 dark:border-white/10")}>{e}</button>
          ))}
        </div>
        <div className="flex flex-wrap gap-1.5">
          {DEPT_COLORS.map((c) => (
            <button key={c} type="button" onClick={() => setColor(c)} aria-label={c}
              className={cx("size-7 rounded-lg border-2 transition", color === c ? "scale-110 border-ink-900 dark:border-white" : "border-transparent")} style={{ background: c }} />
          ))}
        </div>
      </div>
    </Modal>
  );
}

/** All departments of the shop, with how many products each one has. */
export function DepartmentsModal({ onClose }: { onClose: () => void }) {
  const { t, num, lang } = useI18n();
  const { snap, remove, moveToCategory, notify } = useStore();
  const canEdit = useCanEditDepartments();
  const [edit, setEdit] = useState<Category | "new" | null>(null);
  const [drop, setDrop] = useState<Category | null>(null);
  const [target, setTarget] = useState("");
  if (!snap) return null;
  const cats = sortedDepartments(snap.categories, lang);
  const count = (id: string) => snap.products.filter((p) => p.categoryId === id).length;
  const uncategorized = snap.products.filter((p) => !p.categoryId).length;

  const confirmDrop = () => {
    if (!drop) return;
    const ids = snap.products.filter((p) => p.categoryId === drop.id).map((p) => p.id);
    const to = target || null;
    if (ids.length) moveToCategory(ids, to, `نقل ${ids.length} صنف من قسم ${drop.name} قبل حذفه`);
    remove("categories", drop.id, `حذف قسم: ${drop.name}`);
    notify(t("dept.deleted", { name: drop.name }), "warn");
    setDrop(null);
  };

  return (
    <Modal open onClose={onClose} size="md" icon="layers" title={t("dept.title")} sub={t("dept.sub")}
      footer={canEdit ? <Button block icon="plus" onClick={() => setEdit("new")}>{t("dept.new")}</Button> : undefined}>
      {cats.length === 0 ? <EmptyState icon="layers" title={t("dept.empty")} hint={t("dept.emptyHint")} /> : (
        <ul className="divide-y divide-ink-100 rounded-2xl border border-ink-100 dark:divide-white/10 dark:border-white/10">
          {cats.map((c) => {
            const open = isOpenCategory(c.id);
            const n = count(c.id);
            return (
              <li key={c.id} className="flex items-center gap-2.5 px-3 py-2.5">
                <span className="grid size-10 shrink-0 place-items-center rounded-xl text-xl" style={{ background: `${c.color}22` }}>{open ? "💵" : c.emoji}</span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-extrabold text-ink-900 dark:text-white">{open ? t("dept.open") : c.name}</span>
                  <span className="tnum block text-[11px] font-bold text-ink-400">{t("dept.products", { n: num(n, 0) })}{open ? ` · ${t("dept.openHint")}` : ""}</span>
                </span>
                {open ? <Badge tone="slate" icon="lock">{t("dept.auto")}</Badge> : canEdit ? (
                  <span className="flex shrink-0 gap-1">
                    <IconButton icon="edit" label={t("common.edit")} variant="outline" size={32} onClick={() => setEdit(c)} />
                    <IconButton icon="trash" label={t("common.delete")} variant="outline" size={32} className="hover:border-rose-400 hover:text-rose-600"
                      onClick={() => { setTarget(""); setDrop(c); }} />
                  </span>
                ) : null}
              </li>
            );
          })}
        </ul>
      )}
      {uncategorized ? <p className="tnum mt-2 text-[11px] font-bold text-ink-400">{t("dept.noneCount", { n: num(uncategorized, 0) })}</p> : null}
      {!canEdit ? <p className="mt-2 rounded-xl bg-amber-50 p-2.5 text-[11.5px] font-bold text-amber-800 dark:bg-amber-500/10 dark:text-amber-200">{t("dept.readOnly")}</p> : null}

      {edit ? <DepartmentEditor dept={edit === "new" ? undefined : edit} onClose={() => setEdit(null)} onSaved={() => setEdit(null)} /> : null}

      {drop ? (
        <Modal open onClose={() => setDrop(null)} size="sm" icon="trash" title={`${t("common.delete")} · ${drop.name}`}
          footer={<Button block variant="danger" icon="trash" onClick={confirmDrop}>{t("dept.deleteNow")}</Button>}>
          {count(drop.id) ? (
            <div className="space-y-2">
              <p className="text-[12.5px] font-bold text-ink-700 dark:text-ink-200">{t("dept.moveFirst", { n: num(count(drop.id), 0) })}</p>
              <Field label={t("dept.moveTo")}>
                <Select value={target} onChange={(e) => setTarget(e.target.value)}>
                  <option value="">{t("dept.none")}</option>
                  {cats.filter((c) => c.id !== drop.id).map((c) => <option key={c.id} value={c.id}>{isOpenCategory(c.id) ? `💵 ${t("dept.open")}` : `${c.emoji} ${c.name}`}</option>)}
                </Select>
              </Field>
            </div>
          ) : <p className="text-[12.5px] font-bold text-ink-700 dark:text-ink-200">{t("dept.deleteEmpty")}</p>}
          <p className="mt-2 flex items-start gap-1.5 text-[11px] font-bold text-ink-400"><Icon name="alert" size={13} className="mt-0.5 shrink-0" />{t("dept.deleteNote")}</p>
        </Modal>
      ) : null}
    </Modal>
  );
}
