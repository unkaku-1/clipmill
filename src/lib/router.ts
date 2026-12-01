import { useEffect, useState } from "react";

export type Route =
  | { name: "home" }
  | { name: "project"; id: string }
  | { name: "stats" }
  | { name: "admin" };

export function parseHash(hash: string = typeof location === "undefined" ? "" : location.hash): Route {
  const project = hash.match(/^#\/p\/([\w-]+)/);
  if (project) return { name: "project", id: project[1] };
  if (hash.startsWith("#/stats")) return { name: "stats" };
  if (hash.startsWith("#/admin")) return { name: "admin" };
  return { name: "home" };
}

export function navigate(hash: string) {
  if (location.hash === hash) return;
  location.hash = hash;
}

const ROUTE_EVENT = "clipmill:route";

/** Replace the hash without adding history, then tell the router to re-read it. */
export function syncHash(hash: string) {
  history.replaceState(null, "", hash || location.pathname);
  window.dispatchEvent(new Event(ROUTE_EVENT));
}

export function useHashRoute(): Route {
  const [route, setRoute] = useState<Route>(() => parseHash());
  useEffect(() => {
    const onChange = () => setRoute(parseHash());
    window.addEventListener("hashchange", onChange);
    window.addEventListener(ROUTE_EVENT, onChange);
    onChange();
    return () => {
      window.removeEventListener("hashchange", onChange);
      window.removeEventListener(ROUTE_EVENT, onChange);
    };
  }, []);
  return route;
}