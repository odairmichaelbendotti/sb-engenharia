import { useCallback, useEffect, useRef } from "react";
import { useNavigationGuard } from "nextjs-nav-guard";
import { ConfirmDialog } from "../components/ui";

/**
 * Pergunta antes de sair de uma tela com alterações não salvas: navegação dentro do app (menu,
 * voltar, link) e fechar/recarregar a aba. `allowNextNavigation` libera a próxima navegação,
 * para a tela poder trocar de rota logo depois de salvar (o `dirty` só muda no próximo render).
 */
export function useUnsavedChangesGuard(dirty: boolean) {
  const dirtyRef = useRef(dirty);
  const bypassRef = useRef(false);
  useEffect(() => {
    dirtyRef.current = dirty;
    if (!dirty) bypassRef.current = false;
  }, [dirty]);

  const blocker = useNavigationGuard({ enabled: () => dirtyRef.current && !bypassRef.current });

  useEffect(() => {
    if (!dirty) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [dirty]);

  const allowNextNavigation = useCallback(() => {
    bypassRef.current = true;
  }, []);

  const dialog = (
    <ConfirmDialog
      open={blocker.active}
      tone="danger"
      title="Sair sem salvar?"
      confirmLabel="Sair sem salvar"
      cancelLabel="Continuar editando"
      onConfirm={blocker.accept}
      onCancel={blocker.reject}
    >
      As alterações feitas nesta tela ainda não foram salvas e serão perdidas.
    </ConfirmDialog>
  );

  return { dialog, allowNextNavigation };
}
