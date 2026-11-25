"use client";

import NextLink from "next/link";
import { useParams as useNextParams, usePathname, useRouter, useSearchParams as useNextSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, type ComponentProps, type ReactNode } from "react";

// Primitivas da aplicação sobre a navegação nativa do App Router.
type LinkProps = Omit<ComponentProps<typeof NextLink>, "href"> & { to: string };
export function Link({ to, ...props }: LinkProps) { return <NextLink href={to} {...props} />; }
type Active = { isActive: boolean };
type NavLinkProps = Omit<LinkProps, "className" | "children"> & {
  className?: string | ((state: Active) => string);
  children?: ReactNode | ((state: Active) => ReactNode); end?: boolean;
};
export function NavLink({ to, className, children, end, ...props }: NavLinkProps) {
  const pathname = usePathname() ?? "/";
  const isActive = pathname === to || (!end && pathname.startsWith(`${to}/`));
  return <Link to={to} aria-current={isActive ? "page" : undefined} {...props}
    className={typeof className === "function" ? className({ isActive }) : className}>
    {typeof children === "function" ? children({ isActive }) : children}
  </Link>;
}
export function useNavigate() {
  const router = useRouter();
  return useCallback((to: string | number, options?: { replace?: boolean }) => {
    if (typeof to === "number") { if (to < 0) router.back(); else if (to > 0) router.forward(); else router.refresh(); return; }
    if (options?.replace) router.replace(to); else router.push(to);
  }, [router]);
}
export function Navigate({ to, replace }: { to: string; replace?: boolean }) {
  const navigate = useNavigate();
  useEffect(() => { navigate(to, { replace }); }, [navigate, to, replace]);
  return null;
}
export function useLocation() {
  const pathname = usePathname() ?? "/";
  const params = useNextSearchParams();
  const query = params?.toString() ?? "";
  return useMemo(() => ({ pathname, search: query ? `?${query}` : "" }), [pathname, query]);
}
export function useParams<T = Record<string, string | undefined>>() { return useNextParams() as T; }
type SearchInput = URLSearchParams | string | Record<string, string>;
export function useSearchParams() {
  const router = useRouter();
  const pathname = usePathname() ?? "/";
  const current = useNextSearchParams()?.toString() ?? "";
  const params = useMemo(() => new URLSearchParams(current), [current]);
  const setParams = useCallback((value: SearchInput | ((previous: URLSearchParams) => SearchInput), options?: { replace?: boolean }) => {
    const next = new URLSearchParams(typeof value === "function" ? value(new URLSearchParams(current)) : value).toString();
    const href = `${pathname}${next ? `?${next}` : ""}`;
    if (href === `${pathname}${current ? `?${current}` : ""}`) return;
    if (options?.replace) router.replace(href, { scroll: false }); else router.push(href, { scroll: false });
  }, [router, pathname, current]);
  return [params, setParams] as const;
}
