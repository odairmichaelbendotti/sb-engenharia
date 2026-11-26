import { create } from "zustand";
import type { User } from "../../types/user";
import { defaultFetch } from "../services/api";
import { toast } from "sonner";

// Mensagens do backend (em inglês) mostradas ao usuário no perfil
const PROFILE_ERRORS: Record<string, string> = {
  "Email already in use": "Este e-mail já é usado por outra conta.",
  "User email is invalid": "Informe um e-mail válido.",
  "Name and email are required": "Preencha nome e e-mail.",
  "Name must have between 2 and 120 characters": "O nome deve ter entre 2 e 120 caracteres.",
  "Ramal must have up to 40 characters": "O ramal deve ter até 40 caracteres.",
  "Current password is incorrect": "A senha atual está incorreta.",
  "Current and new password are required": "Preencha a senha atual e a nova senha.",
  "New password must have at least 6 characters": "A nova senha deve ter pelo menos 6 caracteres.",
  "New password must be different from the current one": "A nova senha deve ser diferente da atual.",
};

async function profileError(response: Response, fallback: string) {
  const body = await response.json().catch(() => null);
  const message = typeof body?.message === "string" ? body.message : "";
  return new Error(PROFILE_ERRORS[message] ?? fallback);
}

type UserStore = {
  user: User | null;
  fetchUser: () => Promise<void>;
  signin: (email: string, password: string) => Promise<User>;
  logout: () => Promise<boolean>;
  updateProfile: (data: { name: string; email: string; ramal: string }) => Promise<User>;
  changePassword: (data: { currentPassword: string; newPassword: string }) => Promise<void>;
  signup: (data: {
    name: string;
    email: string;
    password: string;
    tenant_id: string;
    ramal?: string;
  }) => Promise<User>;
};

export const useUser = create<UserStore>((set) => ({
  user: null,
  signup: async ({ name, email, password, tenant_id, ramal }) => {
    const response = await defaultFetch(`/signup`, {
      method: "POST",
      credentials: "include",
      body: JSON.stringify({
        name,
        email,
        password,
        tenant_id,
        ramal,
      }),
    });

    if (!response.ok) {
      throw new Error("Failed to sign up");
    }

    const data: User = await response.json();
    set({ user: data });
    return data;
  },
  signin: async (email: string, password: string) => {
    const response = await defaultFetch("/signin", {
      method: "POST",
      credentials: "include",
      body: JSON.stringify({ email, password }),
    });

    if (!response.ok) {
      toast.error("Erro ao fazer login");
      throw new Error("Failed to sign in");
    }

    const data: User = await response.json();
    set({ user: data });
    return data;
  },
  logout: async () => {
    const response = await defaultFetch("/logout", {
      method: "POST",
      credentials: "include",
    });

    if (!response.ok) {
      throw new Error("Failed to logout");
    }

    set({ user: null });
    toast.info("Logout realizado com sucesso");
    return true;
  },
  updateProfile: async ({ name, email, ramal }) => {
    const response = await defaultFetch("/me/profile", {
      method: "PUT",
      credentials: "include",
      body: JSON.stringify({ name, email, ramal }),
    });

    if (!response.ok) {
      throw await profileError(response, "Não foi possível salvar o perfil.");
    }

    const data: User = await response.json();
    set({ user: data });
    return data;
  },
  changePassword: async ({ currentPassword, newPassword }) => {
    const response = await defaultFetch("/me/password", {
      method: "PUT",
      credentials: "include",
      body: JSON.stringify({ currentPassword, newPassword }),
    });

    if (!response.ok) {
      throw await profileError(response, "Não foi possível alterar a senha.");
    }
  },
  fetchUser: async () => {
    const response = await defaultFetch("/me", {
      credentials: "include",
    });

    if (!response.ok) {
      throw new Error(`Failed to fetch user (${response.status})`);
    }

    const data: User = await response.json();
    set({ user: data });
  },
}));
