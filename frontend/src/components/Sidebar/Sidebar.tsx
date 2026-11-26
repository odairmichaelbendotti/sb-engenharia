import { useEffect } from "react";
import { SquareDashedMousePointer, Building2 } from "lucide-react";
import { adminItems } from "./adm-items";
import { empresaItems } from "./empresa-items";
import { engItems } from "./eng-items";
import { gestaoItems } from "./gestao-items";
import { plataformaItems } from "./plataforma-items";
import { useUser } from "../../store/user";
import { useTenants } from "../../store/tenants";
import SidebarGroup from "./SidebarGroup";
import { usePermission } from "../../hooks/usePermission";
import { ProfileMenu } from "../Profile/ProfileMenu";
import { NotificationBell } from "../Notifications/NotificationBell";

const Sidebar = () => {
  const { user } = useUser();
  const {
    canManageOrganization,
    canApproveUsers,
    canViewAdministrativo,
    canViewEngenharia,
    isEmpresaRestricted,
  } = usePermission();
  const { tenantOptions, listTenantOptions } = useTenants();

  useEffect(() => {
    if (tenantOptions.length === 0) {
      listTenantOptions().catch(() => {});
    }
  }, [tenantOptions.length, listTenantOptions]);

  const tenantName = tenantOptions.find((t) => t.id === user?.tenant_id)?.name;

  return (
    <div className="hidden md:flex w-64 shrink-0 px-4 py-5 border-r border-border bg-surface h-full">
      <div className="w-full flex flex-col">
        {/* Logo section */}
        <div className="flex items-center gap-2.5 px-1">
          <SquareDashedMousePointer
            size={22}
            className="text-text-primary shrink-0"
          />
          <p className="font-bold tracking-tight text-text-primary text-base">SB Engenharia</p>
          <div className="ml-auto">
            <NotificationBell />
          </div>
        </div>

        {tenantName && (
          <span className="mt-3 self-start inline-flex items-center gap-1.5 px-2 py-1 rounded-md text-xs font-medium border bg-surface-muted text-text-secondary border-border whitespace-nowrap">
            <Building2 size={12} />
            {tenantName}
          </span>
        )}

        {/* Content section */}
        <div className="flex flex-col h-full mt-6 overflow-y-auto">
          {isEmpresaRestricted ? (
            <SidebarGroup
              label="Acompanhamento"
              items={empresaItems}
            />
          ) : (
            <>
              {canManageOrganization && (
                <SidebarGroup label="Plataforma" items={plataformaItems} />
              )}
              {canApproveUsers && (
                <SidebarGroup label="Gestão" items={gestaoItems} />
              )}
              {canViewAdministrativo && (
                <SidebarGroup label="Administrativo" items={adminItems} />
              )}
              {canViewEngenharia && (
                <SidebarGroup label="Engenharia" items={engItems} />
              )}
            </>
          )}
        </div>

        {/* Rodapé: perfil do usuário (editar perfil ou sair) */}
        <div className="border-t border-border pt-4 mt-4">
          <ProfileMenu tenantName={tenantName} />
        </div>
      </div>
    </div>
  );
};

export default Sidebar;
