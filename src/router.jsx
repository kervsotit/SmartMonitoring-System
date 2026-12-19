import RequireAuth from "./components/RequireAuth.jsx";
import AuthLayout from "./layouts/AuthLayout.jsx";

const routes = [
  {
    path: "/",
    lazy: async () => ({ Component: (await import("./pages/Login.jsx")).default }),
  },
  {
    path: "/admin",
    Component: RequireAuth,
    children: [{
      Component: AuthLayout,
      children: [
        {
          index: true,
          lazy: async () => ({ Component: (await import("./pages/Dashboard.jsx")).default }),
        },
        { path: "sales", lazy: async () => ({ Component: (await import("./pages/Sales.jsx")).default }) },
        { path: "products", lazy: async () => ({ Component: (await import("./pages/Products.jsx")).default }) },
        { path: "purchasing", lazy: async () => ({ Component: (await import("./pages/Purchasing.jsx")).default }) },
        { path: "cashier", lazy: async () => ({ Component: (await import("./pages/Cashier.jsx")).default }) },
        { path: "analytics", lazy: async () => ({ Component: (await import("./pages/Analytics.jsx")).default }) },
        { path: "forecasting", lazy: async () => ({ Component: (await import("./pages/Forecasting.jsx")).default }) },
        { path: "reports", lazy: async () => ({ Component: (await import("./pages/Reports.jsx")).default }) },
        { path: "settings", lazy: async () => ({ Component: (await import("./pages/Settings.jsx")).default }) },
        { path: "transaction", lazy: async () => ({ Component: (await import("./pages/Transaction.jsx")).default }) },
        { path: "transaction/:saleId", lazy: async () => ({ Component: (await import("./pages/Transaction.jsx")).default }) },
      ],
    }],
  },
];

export default routes;
