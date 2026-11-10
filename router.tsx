import { MutationCache, QueryCache, QueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { createRouter } from "@tanstack/react-router";
import { routeTree } from "./routeTree.gen";

export const getRouter = () => {
  // Friendly, content-free toasts for background failures; pages still show their own errors.
  const queryClient = new QueryClient({
    queryCache: new QueryCache({ onError: (_e, q) => { if (q.state.data !== undefined) toast.error("Couldn't refresh. Check your connection."); } }),
    mutationCache: new MutationCache({ onError: () => toast.error("Something went wrong. Please try again.") }),
  });

  const router = createRouter({
    routeTree,
    context: { queryClient },
    scrollRestoration: true,
    defaultPreloadStaleTime: 0,
  });

  return router;
};
