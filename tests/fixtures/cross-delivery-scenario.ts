export const crossDeliveryScenario = {
  name: "three-order-sales",
  csv: [
    "id,amount,cost,day,channel",
    "001,50,20,2026-01-01,Shop",
    "002,100,40,2026-01-02,Web",
    "003,200,80,2026-01-03,Web",
    ""
  ].join("\n"),
  mappings: [
    ["id", "ORDER"],
    ["amount", "REVENUE"],
    ["cost", "COST"],
    ["day", "TIME"],
    ["channel", "CHANNEL"]
  ] as const,
  metricRules: (versionId: string) => ({
    versionId,
    grain: "ORDER" as const,
    currency: "USD",
    currencyMode: "SINGLE" as const,
    revenueBasis: "NET" as const,
    costBasis: "COGS" as const,
    refundsIncluded: true,
    discountsIncluded: true,
    taxIncluded: false,
    shippingIncluded: false,
    cancellationTreatment: "ALREADY_EXCLUDED" as const,
    returnTreatment: "ALREADY_NETTED" as const,
    timezone: "America/New_York"
  }),
  browserRuleSelections: [
    ["What does one row represent?", "ORDER"],
    ["Currency structure", "SINGLE"],
    ["Revenue basis", "NET"],
    ["Cost basis", "COGS"],
    ["Refunds already included in revenue?", "true"],
    ["Discounts already included in revenue?", "true"],
    ["Tax already included in revenue?", "false"],
    ["Shipping already included in revenue?", "false"],
    ["Cancelled orders", "ALREADY_EXCLUDED"],
    ["Returned units", "ALREADY_NETTED"],
    ["Marketing attribution (source-reported only)", "UNCONFIRMED"],
    ["Marketing spend occurs once per source row (no campaign spend repeated per conversion)", "false"]
  ] as const,
  webFilter: { type: "CATEGORY" as const, field: "channel", value: "Web" },
  widget: { id: "cross-delivery-revenue-channel", kind: "BAR" as const, metricKey: "REVENUE" as const, title: "Revenue by channel", dimensionField: "channel" },
  expected: {
    kpis: { REVENUE: 350, COST: 140, PROFIT: 210, GROSS_MARGIN: 0.6, ORDERS: 3 },
    channelRevenue: { Shop: 50, Web: 300 },
    webFilteredRevenue: 300,
    reportRevenue: 350,
    filteredReportRevenue: 300
  }
} as const;
