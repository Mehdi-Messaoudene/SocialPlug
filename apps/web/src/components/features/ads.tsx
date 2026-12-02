"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Field, FieldLabel, FieldGroup } from "@/components/ui/field";
import { useOps } from "./operations";
type Data = Record<string, any>;
export function Ads({
  accounts,
  cached,
}: {
  accounts: Data[];
  cached: Data[];
}) {
  const { run, busy } = useOps();
  const [accountId, setAccount] = useState(
    accounts.find((a) => a.platform === "FACEBOOK")?.id ?? "",
  );
  const [adAccountId, setAdAccount] = useState("");
  const [kind, setKind] = useState("campaign");
  const [name, setName] = useState("");
  const [parent, setParent] = useState("");
  const [budget, setBudget] = useState(1000);
  const [country, setCountry] = useState("DZ");
  const [postId, setPostId] = useState("");
  const [creativeId, setCreative] = useState("");
  const [rows, setRows] = useState<Data[]>(cached);
  const [insights, setInsights] = useState<Data[]>([]);
  return (
    <div className="feature-columns">
      <section className="panel">
        <h2>Préparer une publicité</h2>
        <p className="section-description">
          Les créations sont envoyées en pause. Budgets en centimes de la devise
          du compte publicitaire.
        </p>
        <FieldGroup className="feature-form">
          <Field>
            <FieldLabel>Compte Facebook</FieldLabel>
            <select
              className="native-select"
              aria-label="Compte Facebook publicitaire"
              value={accountId}
              onChange={(e) => setAccount(e.target.value)}
            >
              <option value="">Choisir un compte</option>
              {accounts
                .filter((a) => a.platform === "FACEBOOK")
                .map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.username}
                  </option>
                ))}
            </select>
          </Field>
          <Field>
            <FieldLabel htmlFor="ad-account">
              Compte publicitaire (act_…)
            </FieldLabel>
            <Input
              id="ad-account"
              value={adAccountId}
              onChange={(e) => setAdAccount(e.target.value)}
            />
          </Field>
          <Field>
            <FieldLabel>Type</FieldLabel>
            <select
              aria-label="Type publicitaire"
              className="native-select"
              value={kind}
              onChange={(e) => setKind(e.target.value)}
            >
              <option value="campaign">Campagne</option>
              <option value="adset">Ensemble</option>
              <option value="ad">Publicité</option>
              <option value="boost">Boost d’une publication</option>
            </select>
          </Field>
          <Field>
            <FieldLabel htmlFor="ad-name">Nom</FieldLabel>
            <Input
              id="ad-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
            />
          </Field>
          {kind !== "campaign" && (
            <Field>
              <FieldLabel htmlFor="ad-parent">
                {kind === "ad"
                  ? "Identifiant de l’ensemble"
                  : "Identifiant de la campagne"}
              </FieldLabel>
              <Input
                id="ad-parent"
                value={parent}
                onChange={(e) => setParent(e.target.value)}
              />
            </Field>
          )}
          {["adset", "boost"].includes(kind) && (
            <>
              <Field>
                <FieldLabel htmlFor="ad-budget">
                  Budget quotidien (centimes)
                </FieldLabel>
                <Input
                  id="ad-budget"
                  type="number"
                  min={1}
                  step={1}
                  value={budget}
                  onChange={(e) => setBudget(Number(e.target.value))}
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="ad-country">
                  Pays de l’audience (code ISO)
                </FieldLabel>
                <Input
                  id="ad-country"
                  maxLength={2}
                  value={country}
                  onChange={(e) => setCountry(e.target.value.toUpperCase())}
                />
              </Field>
            </>
          )}
          {kind === "ad" && (
            <Field>
              <FieldLabel htmlFor="ad-creative">
                Identifiant de la création
              </FieldLabel>
              <Input
                id="ad-creative"
                value={creativeId}
                onChange={(e) => setCreative(e.target.value)}
              />
            </Field>
          )}
          {kind === "boost" && (
            <Field>
              <FieldLabel htmlFor="boost-post">
                Identifiant de publication Facebook (page_post)
              </FieldLabel>
              <Input
                id="boost-post"
                value={postId}
                onChange={(e) => setPostId(e.target.value)}
              />
            </Field>
          )}
        </FieldGroup>
        <Button
          disabled={busy || !accountId || !adAccountId || !name}
          onClick={() =>
            void run(
              kind === "boost"
                ? "boost_post"
                : kind === "campaign"
                  ? "create_campaign"
                  : kind === "adset"
                    ? "create_ad_set"
                    : "create_ad",
              kind === "boost"
                ? {
                    accountId,
                    adAccountId,
                    name,
                    campaignId: parent,
                    postId,
                    dailyBudget: budget,
                    targeting: { geo_locations: { countries: [country] } },
                  }
                : {
                    accountId,
                    adAccountId,
                    type: kind,
                    name,
                    data:
                      kind === "campaign"
                        ? {
                            objective: "OUTCOME_ENGAGEMENT",
                            special_ad_categories: [],
                          }
                        : kind === "adset"
                          ? {
                              campaign_id: parent,
                              daily_budget: budget,
                              billing_event: "IMPRESSIONS",
                              optimization_goal: "POST_ENGAGEMENT",
                              targeting: {
                                geo_locations: { countries: [country] },
                              },
                            }
                          : {
                              adset_id: parent,
                              creative: { creative_id: creativeId },
                            },
                  },
            )
          }
        >
          Vérifier avant création
        </Button>
      </section>
      <section className="panel">
        <h2>Campagnes et résultats</h2>
        <div className="button-row">
          <Button
            variant="outline"
            disabled={busy || !accountId || !adAccountId}
            onClick={async () => {
              const r = await run("list_ad_sets", { accountId, adAccountId });
              if (r) setRows(r.data ?? []);
            }}
          >
            Charger les ensembles
          </Button>
          <Button
            variant="outline"
            disabled={busy || !accountId || !adAccountId}
            onClick={async () => {
              const r = await run("list_ads", { accountId, adAccountId });
              if (r) setRows(r.data ?? []);
            }}
          >
            Charger les publicités
          </Button>
          <Button
            variant="outline"
            disabled={busy || !accountId || !adAccountId}
            onClick={async () => {
              const r = await run("list_campaigns", { accountId, adAccountId });
              if (r) setRows(r.data ?? []);
            }}
          >
            Charger les campagnes
          </Button>
          <Button
            variant="outline"
            disabled={busy || !accountId || !adAccountId}
            onClick={async () => {
              const r = await run("get_ads_insights", {
                accountId,
                adAccountId,
              });
              if (r) setInsights(r.data ?? []);
            }}
          >
            Charger les résultats
          </Button>
        </div>
        {rows.map((r) => (
          <article className="automation-row" key={r.id}>
            <strong>{r.name}</strong>
            <p>{r.status}</p>
            <div className="button-row">
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  void run("update_campaign", {
                    accountId: r.accountId ?? accountId,
                    externalId: r.externalId ?? r.id,
                    data: { status: "PAUSED" },
                  })
                }
              >
                Mettre en pause
              </Button>
              <Button
                size="sm"
                variant="outline"
                onClick={() =>
                  void run("update_campaign", {
                    accountId: r.accountId ?? accountId,
                    externalId: r.externalId ?? r.id,
                    data: { status: "ACTIVE" },
                  })
                }
              >
                Vérifier l’activation
              </Button>
            </div>
          </article>
        ))}
        {!rows.length && <p className="empty-copy">Aucune campagne chargée.</p>}
        {insights.map((r, i) => (
          <article className="stat-post" key={i}>
            <strong>{r.campaign_name}</strong>
            <p>
              {r.impressions} impressions · {r.clicks} clics · dépenses :{" "}
              {r.spend}
            </p>
          </article>
        ))}
      </section>
    </div>
  );
}
