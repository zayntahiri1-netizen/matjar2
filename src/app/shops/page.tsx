"use client";

import React, { useState } from "react";
import { useI18n } from "@/lib/i18n";
import { useStore } from "@/lib/store";
import { PageBody, PageHead } from "@/components/Page";
import { AddShopFlow, ShopsSection } from "@/components/SettingsShops";
import { Button } from "@/components/ui";

/** The owner's shops: open one on this device, add one (independent or with a shared catalogue), close one. */
export default function ShopsPage() {
  const { t } = useI18n();
  const { snap, shops } = useStore();
  const [adding, setAdding] = useState(false);
  if (!snap) return <div className="grid h-full place-items-center text-sm font-bold text-ink-400">{t("common.loading")}</div>;
  return (
    <div className="flex h-full flex-col">
      <PageHead icon="store" title={t("shops.title")} sub={shops.length > 1 ? t("shops.count", { n: shops.length }) : t("shops.pageSub")}
        actions={<Button icon="plus" onClick={() => setAdding(true)}>{t("shops.add")}</Button>} />
      <PageBody>
        <ShopsSection className="" />
      </PageBody>
      <AddShopFlow open={adding} onClose={() => setAdding(false)} />
    </div>
  );
}
