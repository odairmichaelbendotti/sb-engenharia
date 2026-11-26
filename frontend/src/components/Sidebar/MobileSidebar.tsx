import { useEffect, useState } from "react";
import { Menu, X, Building2 } from "lucide-react";
import { adminItems } from "./adm-items";
import { empresaItems } from "./empresa-items";
import { engItems } from "./eng-items";
import { gestaoItems } from "./gestao-items";
import { plataformaItems } from "./plataforma-items";
import { useUser } from "../../store/user";
import { useTenants } from "../../store/tenants";
import SidebarGroup from "./SidebarGroup";
import { usePermission } from "../../hooks/usePermission";
import { IconButton } from "../ui";
import { ProfileMenu } from "../Profile/ProfileMenu";
import { NotificationBell } from "../Notifications/NotificationBell";

const MobileSidebar = () => {
  const [isOpen, setIsOpen] = useState(false);
  const { user } = useUser();
  const {
    canViewAdministrativo,
    canViewEngenharia,
    canApproveUsers,
    isEmpresaRestricted,
  } = usePermission();
  const { tenantOptions, listTenantOptions } = useTenants();

  useEffect(() => {
    if (tenantOptions.length === 0) {
      listTenantOptions().catch(() => {});
    }
  }, [tenantOptions.length, listTenantOptions]);

  const tenantName = tenantOptions.find((t) => t.id === user?.tenant_id)?.name;

  function handleLinkClick() {
    setIsOpen(false);
  }

  return (
    <>
      {/* Mobile Header */}
      <div className="md:hidden fixed top-0 left-0 right-0 h-16 bg-surface border-b border-border z-40 flex items-center justify-between px-4">
        <div className="flex items-center gap-3">
          <span className="font-bold tracking-tight text-text-primary text-base">SB Engenharia</span>
        </div>
        <div className="flex items-center gap-1">
          <NotificationBell align="right" />
          <IconButton
            icon={isOpen ? X : Menu}
            label={isOpen ? "Fechar menu" : "Abrir menu"}
            onClick={() => setIsOpen(!isOpen)}
          />
        </div>
      </div>

      {/* Mobile Sidebar Overlay */}
      {isOpen && (
        <div
          className="md:hidden fixed inset-0 bg-black/50 z-40"
          onClick={() => setIsOpen(false)}
        />
      )}

      {/* Mobile Sidebar Drawer */}
      <div
        className={`md:hidden fixed top-0 left-0 bottom-0 w-72 bg-surface z-50 transform transition-transform duration-300 ease-in-out ${
          isOpen ? "translate-x-0" : "-translate-x-full"
        }`}
      >
        <div className="flex flex-col h-full p-4">
          {/* Header */}
          <div className="flex items-center justify-between mb-6">
            <div className="flex items-center gap-3">
              <span className="font-bold tracking-tight text-text-primary text-base">SB Engenharia</span>
            </div>
            <IconButton icon={X} label="Fechar menu" onClick={() => setIsOpen(false)} />
          </div>

          {tenantName && (
            <span className="mb-4 self-start inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium border bg-surface-muted text-text-secondary border-border whitespace-nowrap">
              <Building2 size={12} />
              {tenantName}
            </span>
          )}

          {/* Navigation */}
          <div className="flex-1 overflow-y-auto">
            {isEmpresaRestricted ? (
              <SidebarGroup
                label="Acompanhamento"
                items={empresaItems}
                onNavigate={handleLinkClick}
              />
            ) : (
              <>
                {user?.role === "PLATFORM_ADMIN" && (
                  <SidebarGroup
                    label="Plataforma"
                    items={plataformaItems}
                    onNavigate={handleLinkClick}
                  />
                )}
                {canApproveUsers && (
                  <SidebarGroup
                    label="Gestão"
                    items={gestaoItems}
                    onNavigate={handleLinkClick}
                  />
                )}
                {canViewAdministrativo && (
                  <SidebarGroup
                    label="Administrativo"
                    items={adminItems}
                    onNavigate={handleLinkClick}
                  />
                )}
                {canViewEngenharia && (
                  <SidebarGroup
                    label="Engenharia"
                    items={engItems}
                    onNavigate={handleLinkClick}
                  />
                )}
              </>
            )}
          </div>

          {/* Rodapé: perfil do usuário (editar perfil ou sair) */}
          <div className="border-t border-border pt-4 mt-4">
            <ProfileMenu tenantName={tenantName} onSelect={handleLinkClick} />
          </div>
        </div>
      </div>
    </>
  );
};

export default MobileSidebar;
