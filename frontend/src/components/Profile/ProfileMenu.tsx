import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { createPortal } from "react-dom";
import { ChevronsUpDown, LogOut, UserRound, type LucideIcon } from "lucide-react";
import { useNavigate } from "../../navigation";
import { useUser } from "../../store/user";
import { getInitials } from "../../utils/get-initial";
import { cx } from "../../utils/cx";
import { ConfirmDialog } from "../ui";
import { ProfileModal } from "./ProfileModal";

interface ProfileMenuProps {
  tenantName?: string | undefined;
  // Chamado ao escolher uma opção (o menu mobile fecha a gaveta)
  onSelect?: () => void;
}

/**
 * Rodapé do menu lateral: avatar, nome e e-mail. Ao clicar abre as opções
 * "Meu perfil" (modal de edição) e "Sair" (com confirmação).
 */
export function ProfileMenu({ tenantName, onSelect }: ProfileMenuProps) {
  const navigate = useNavigate();
  const { user, logout } = useUser();
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  const name = user?.name || "Usuário";

  // Fecha ao clicar fora ou com Esc; foco no primeiro item ao abrir
  useEffect(() => {
    if (!open) return;
    menuRef.current?.querySelector<HTMLButtonElement>("[role=menuitem]")?.focus();
    function onPointerDown(e: MouseEvent) {
      const target = e.target as Node;
      if (!menuRef.current?.contains(target) && !buttonRef.current?.contains(target)) setOpen(false);
    }
    function onKeyDown(e: globalThis.KeyboardEvent) {
      if (e.key !== "Escape") return;
      e.stopImmediatePropagation();
      setOpen(false);
      buttonRef.current?.focus();
    }
    document.addEventListener("mousedown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [open]);

  function choose(action: () => void) {
    setOpen(false);
    onSelect?.();
    action();
  }

  async function handleLogout() {
    setLoggingOut(true);
    try {
      await logout();
      setConfirmLogout(false);
      navigate("/signin");
    } catch (error) {
      console.error("Failed to logout:", error);
    } finally {
      setLoggingOut(false);
    }
  }

  // Setas para cima/baixo percorrem os itens
  function onMenuKeyDown(e: KeyboardEvent<HTMLDivElement>) {
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    e.preventDefault();
    const items = [...(menuRef.current?.querySelectorAll<HTMLButtonElement>("[role=menuitem]") ?? [])];
    const index = items.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === "ArrowDown" ? (index + 1) % items.length : (index - 1 + items.length) % items.length;
    items[next]?.focus();
  }

  return (
    <div className="relative">
      <button
        ref={buttonRef}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        className={cx(
          "w-full flex items-center gap-3 rounded-lg p-1.5 text-left cursor-pointer transition-colors",
          "hover:bg-surface-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary-500/30",
          open && "bg-surface-muted",
        )}
      >
        <span className="w-9 h-9 bg-primary-500 rounded-full flex items-center justify-center text-white font-semibold text-xs shrink-0">
          {getInitials(name)}
        </span>
        <span className="flex-1 min-w-0">
          <span className="block text-sm font-semibold text-text-primary truncate">{name}</span>
          <span className="block text-xs text-text-secondary truncate">{user?.email}</span>
        </span>
        <ChevronsUpDown size={14} className="text-text-muted shrink-0" />
      </button>

      {open && (
        <div
          ref={menuRef}
          id={menuId}
          role="menu"
          aria-label="Conta"
          onKeyDown={onMenuKeyDown}
          className="absolute bottom-full left-0 right-0 mb-2 z-20 rounded-lg border border-border bg-surface shadow-lg p-1 animate-row-in"
        >
          <MenuItem icon={UserRound} label="Meu perfil" onClick={() => choose(() => setProfileOpen(true))} />
          <div className="my-1 mx-1 border-t border-border" />
          <MenuItem icon={LogOut} label="Sair da conta" danger onClick={() => choose(() => setConfirmLogout(true))} />
        </div>
      )}

      {/* Em portal: a gaveta mobile usa transform, que prenderia o modal fixo dentro dela.
          Só monta com um diálogo aberto (o document não existe no render do servidor) */}
      {(profileOpen || confirmLogout) &&
        createPortal(
        <>
          <ProfileModal open={profileOpen} tenantName={tenantName} onClose={() => setProfileOpen(false)} />
          <ConfirmDialog
            open={confirmLogout}
            tone="neutral"
            icon={LogOut}
            title="Sair da conta?"
            confirmLabel="Sair"
            loading={loggingOut}
            onConfirm={handleLogout}
            onCancel={() => setConfirmLogout(false)}
          >
            Sua sessão será encerrada neste navegador. Para voltar, entre de novo com e-mail e senha.
          </ConfirmDialog>
        </>,
        document.body,
        )}
    </div>
  );
}

interface MenuItemProps {
  icon: LucideIcon;
  label: string;
  danger?: boolean;
  onClick: () => void;
}

// Mesmo item compacto do menu ⋯ das listas
function MenuItem({ icon: Icon, label, danger = false, onClick }: MenuItemProps) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className={cx(
        "w-full flex items-center gap-2 h-8 px-2 rounded-md text-xs font-medium text-left cursor-pointer transition-colors",
        "focus-visible:outline-none",
        danger
          ? "text-danger-text hover:bg-danger-bg focus-visible:bg-danger-bg"
          : "text-text-primary hover:bg-surface-muted focus-visible:bg-surface-muted",
      )}
    >
      <Icon size={13} className="shrink-0" />
      {label}
    </button>
  );
}
