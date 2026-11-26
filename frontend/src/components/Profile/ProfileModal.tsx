import { useState, type FormEvent } from "react";
import { Building2, KeyRound, Mail, Phone, Save, User as UserIcon, UserRound } from "lucide-react";
import { toast } from "sonner";
import { useUser } from "../../store/user";
import { getInitials } from "../../utils/get-initial";
import { normalizeEmail, normalizeProperName } from "../../utils/normalization/text-normalizers";
import { ROLE_LABELS } from "../../screens/Users/role-labels";
import PasswordInput from "../../screens/auth/PasswordInput";
import {
  Badge,
  Button,
  ConfirmDialog,
  Field,
  FormSection,
  Input,
  Modal,
  ModalBody,
  ModalFooter,
  ModalHeader,
} from "../ui";

const MIN_PASSWORD_LENGTH = 6;
const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface ProfileModalProps {
  open: boolean;
  tenantName?: string | undefined;
  onClose: () => void;
}

type FormErrors = Partial<Record<"name" | "email" | "ramal" | "currentPassword" | "newPassword" | "confirmPassword", string>>;

/**
 * Edição dos dados do próprio usuário: nome, e-mail, ramal e, opcionalmente, a senha.
 * Perfil de acesso e organização aparecem só para leitura (quem muda é a gestão).
 * Antes de gravar, um diálogo resume o que vai mudar; fechar com alterações pede confirmação.
 */
export function ProfileModal({ open, tenantName, onClose }: ProfileModalProps) {
  // O conteúdo só monta aberto: cada abertura começa com os dados atuais do usuário
  if (!open) return null;
  return <ProfileForm tenantName={tenantName} onClose={onClose} />;
}

function ProfileForm({ tenantName, onClose }: Omit<ProfileModalProps, "open">) {
  const { user, updateProfile, changePassword } = useUser();
  const initial = { name: user?.name ?? "", email: user?.email ?? "", ramal: user?.ramal ?? "" };

  const [name, setName] = useState(initial.name);
  const [email, setEmail] = useState(initial.email);
  const [ramal, setRamal] = useState(initial.ramal);
  const [editPassword, setEditPassword] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [errors, setErrors] = useState<FormErrors>({});
  const [confirmSave, setConfirmSave] = useState(false);
  const [confirmDiscard, setConfirmDiscard] = useState(false);
  const [saving, setSaving] = useState(false);

  const clean = {
    name: normalizeProperName(name),
    email: normalizeEmail(email),
    ramal: ramal.trim(),
  };
  const profileChanged =
    clean.name !== initial.name || clean.email !== initial.email.toLowerCase() || clean.ramal !== initial.ramal;
  const passwordFilled = editPassword && Boolean(currentPassword || newPassword || confirmPassword);
  const dirty = profileChanged || passwordFilled;
  const emailChanged = clean.email !== initial.email.toLowerCase();

  function validate() {
    const next: FormErrors = {};
    if (clean.name.length < 2) next.name = "Informe seu nome.";
    if (!EMAIL_PATTERN.test(clean.email)) next.email = "Informe um e-mail válido.";
    if (clean.ramal.length > 40) next.ramal = "Até 40 caracteres.";
    if (passwordFilled) {
      if (!currentPassword) next.currentPassword = "Informe a senha atual.";
      if (newPassword.length < MIN_PASSWORD_LENGTH) next.newPassword = `Mínimo de ${MIN_PASSWORD_LENGTH} caracteres.`;
      else if (newPassword === currentPassword) next.newPassword = "Use uma senha diferente da atual.";
      if (confirmPassword !== newPassword) next.confirmPassword = "As senhas não coincidem.";
    }
    setErrors(next);
    return Object.keys(next).length === 0;
  }

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!dirty || !validate()) return;
    setConfirmSave(true);
  }

  function requestClose() {
    if (saving) return;
    if (dirty) setConfirmDiscard(true);
    else onClose();
  }

  function cancelPasswordChange() {
    setEditPassword(false);
    setCurrentPassword("");
    setNewPassword("");
    setConfirmPassword("");
    setErrors((prev) => ({ ...prev, currentPassword: undefined, newPassword: undefined, confirmPassword: undefined }));
  }

  async function handleConfirmSave() {
    setSaving(true);
    try {
      // Senha primeiro: se a atual estiver errada, nada é gravado
      if (passwordFilled) await changePassword({ currentPassword, newPassword });
      if (profileChanged) await updateProfile(clean);
      toast.success("Perfil atualizado");
      onClose();
    } catch (error) {
      setConfirmSave(false);
      const message = error instanceof Error ? error.message : "Não foi possível salvar o perfil.";
      if (message.includes("senha atual")) setErrors((prev) => ({ ...prev, currentPassword: message }));
      else if (message.includes("e-mail")) setErrors((prev) => ({ ...prev, email: message }));
      toast.error(message);
    } finally {
      setSaving(false);
    }
  }

  const changes = [
    clean.name !== initial.name && "nome",
    emailChanged && "e-mail",
    clean.ramal !== initial.ramal && "ramal",
    passwordFilled && "senha",
  ].filter(Boolean) as string[];

  return (
    <>
      <Modal open size="md" onClose={requestClose}>
        <ModalHeader
          icon={UserRound}
          title="Meu perfil"
          description="Seus dados de contato e acesso ao sistema"
          onClose={requestClose}
        />
        <form onSubmit={handleSubmit} className="flex flex-col flex-1 min-h-0" noValidate>
          <ModalBody className="space-y-6">
            {/* Identificação: só leitura */}
            <div className="flex items-center gap-3 rounded-lg border border-border bg-surface-muted px-3.5 py-3">
              <div className="w-10 h-10 bg-primary-500 rounded-full flex items-center justify-center text-white font-semibold text-sm shrink-0">
                {getInitials(clean.name || "Usuário")}
              </div>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-semibold text-text-primary truncate">{clean.name || "Usuário"}</p>
                <div className="mt-1 flex flex-wrap items-center gap-1.5">
                  {user?.role && <Badge>{ROLE_LABELS[user.role]}</Badge>}
                  {tenantName && (
                    <Badge icon={Building2} className="max-w-full">
                      <span className="truncate">{tenantName}</span>
                    </Badge>
                  )}
                </div>
              </div>
            </div>

            <FormSection title="Dados pessoais" icon={UserIcon}>
              <Field label="Nome" required error={errors.name}>
                <Input
                  icon={UserIcon}
                  value={name}
                  maxLength={120}
                  autoComplete="name"
                  onChange={(e) => setName(e.target.value)}
                  onBlur={(e) => setName(normalizeProperName(e.target.value))}
                />
              </Field>
              <Field
                label="E-mail"
                required
                error={errors.email}
                hint={emailChanged ? "Este passará a ser o e-mail de acesso ao sistema." : "Usado para entrar no sistema."}
              >
                <Input
                  type="email"
                  icon={Mail}
                  value={email}
                  autoComplete="email"
                  onChange={(e) => setEmail(e.target.value)}
                  onBlur={(e) => setEmail(normalizeEmail(e.target.value))}
                />
              </Field>
              <Field label="Ramal" error={errors.ramal} hint="Opcional. Usado nas designações de fiscalização.">
                <Input
                  icon={Phone}
                  value={ramal}
                  maxLength={40}
                  placeholder="Ex.: 5174"
                  onChange={(e) => setRamal(e.target.value)}
                />
              </Field>
            </FormSection>

            <FormSection
              title="Senha"
              icon={KeyRound}
              action={
                editPassword ? (
                  <Button type="button" variant="ghost" size="sm" onClick={cancelPasswordChange}>
                    Cancelar troca
                  </Button>
                ) : (
                  <Button type="button" variant="secondary" size="sm" onClick={() => setEditPassword(true)}>
                    Alterar senha
                  </Button>
                )
              }
            >
              {editPassword ? (
                <>
                  <Field label="Senha atual" required error={errors.currentPassword}>
                    <PasswordInput value={currentPassword} onChange={setCurrentPassword} />
                  </Field>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field
                      label="Nova senha"
                      required
                      error={errors.newPassword}
                      hint={`Mínimo de ${MIN_PASSWORD_LENGTH} caracteres.`}
                    >
                      <PasswordInput value={newPassword} onChange={setNewPassword} />
                    </Field>
                    <Field label="Confirmar nova senha" required error={errors.confirmPassword}>
                      <PasswordInput value={confirmPassword} onChange={setConfirmPassword} />
                    </Field>
                  </div>
                </>
              ) : (
                <p className="text-xs text-text-secondary">
                  Para trocar a senha, será preciso informar a senha atual.
                </p>
              )}
            </FormSection>
          </ModalBody>
          <ModalFooter>
            <Button type="button" variant="ghost" onClick={requestClose} disabled={saving}>
              Cancelar
            </Button>
            <Button type="submit" icon={Save} disabled={!dirty} loading={saving}>
              Salvar alterações
            </Button>
          </ModalFooter>
        </form>
      </Modal>

      <ConfirmDialog
        open={confirmSave}
        tone="neutral"
        icon={Save}
        title="Salvar alterações no perfil?"
        confirmLabel="Salvar alterações"
        loading={saving}
        onConfirm={handleConfirmSave}
        onCancel={() => setConfirmSave(false)}
      >
        <p>
          Serão atualizados: <span className="font-semibold text-text-primary">{changes.join(", ")}</span>.
        </p>
        {emailChanged && (
          <p>
            Nos próximos acessos, entre com <span className="font-semibold text-text-primary">{clean.email}</span>.
          </p>
        )}
        {(clean.name !== initial.name || emailChanged || clean.ramal !== initial.ramal) && (
          <p>Se você é fiscal de algum contrato, o contato da fiscalização também é atualizado.</p>
        )}
      </ConfirmDialog>

      <ConfirmDialog
        open={confirmDiscard}
        tone="danger"
        title="Descartar alterações?"
        confirmLabel="Descartar"
        cancelLabel="Continuar editando"
        onConfirm={() => {
          setConfirmDiscard(false);
          onClose();
        }}
        onCancel={() => setConfirmDiscard(false)}
      >
        As alterações feitas no perfil ainda não foram salvas e serão perdidas.
      </ConfirmDialog>
    </>
  );
}
