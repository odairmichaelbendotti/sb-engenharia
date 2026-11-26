import { EndpointRegistry, type HttpResponse as Response, type HttpRequest as Request } from "../transport.js";
import { UserController } from "../controllers/UserController.js";
import { SignUpUseCase } from "../../application/usecases/user/SignUpUseCase.js";
import { PrismaUserRepository } from "../../infrastructure/database/prisma/PrismaUserRepository.js";
import { HashGenerator } from "../../infrastructure/cryptography/HashGenerator.js";
import { SignInUseCase } from "../../application/usecases/user/SignInUseCase.js";
import { TokenGenerator } from "../../infrastructure/cryptography/TokenGenerator.js";
import { AuthMiddleware } from "../middleware/AuthMiddleware.js";
import { PrismaTenantRepository } from "../../infrastructure/database/prisma/PrismaTenantRepository.js";
import { ListUnapprovedUsersUseCase } from "../../application/usecases/user/ListUnapprovedUsersUseCase.js";
import { ApproveUserUseCase } from "../../application/usecases/user/ApproveUserUseCase.js";
import { DisapproveUserUseCase } from "../../application/usecases/user/DisapproveUserUseCase.js";
import { ListUsersUseCase } from "../../application/usecases/user/ListUsersUseCase.js";
import { UpdateUserRoleUseCase } from "../../application/usecases/user/UpdateUserRoleUseCase.js";
import { UpdateProfileUseCase } from "../../application/usecases/user/UpdateProfileUseCase.js";
import { ChangePasswordUseCase } from "../../application/usecases/user/ChangePasswordUseCase.js";

export const UserRoutes = new EndpointRegistry();

const repository = new PrismaUserRepository();
const hash = new HashGenerator();
const token = new TokenGenerator();
const tenantRepository = new PrismaTenantRepository();
const unapprovedUsers = new ListUnapprovedUsersUseCase(repository);
const approveUser = new ApproveUserUseCase(repository);
const disaproveUser = new DisapproveUserUseCase(repository);
const listUsers = new ListUsersUseCase(repository);
const updateUserRole = new UpdateUserRoleUseCase(repository);
const updateProfile = new UpdateProfileUseCase(repository);
const changePassword = new ChangePasswordUseCase(repository, hash, hash);

const signUp = new SignUpUseCase(repository, hash, token, tenantRepository);
const signIn = new SignInUseCase(repository, hash, token);
const userController = new UserController(
  signUp,
  signIn,
  unapprovedUsers,
  approveUser,
  disaproveUser,
  listUsers,
  updateUserRole,
  updateProfile,
  changePassword,
);
const middleware = new AuthMiddleware(token, repository);

UserRoutes.post("/signup", (req: Request, res: Response) => {
  return userController.signup(req, res);
});

UserRoutes.post("/signin", (req: Request, res: Response) => {
  return userController.signin(req, res);
});

UserRoutes.post("/logout", (req: Request, res: Response) => {
  return userController.logout(req, res);
});

UserRoutes.get("/me", middleware.handle, (req: Request, res: Response) => {
  res.set("Cache-Control", "no-store");
  res.json(req.user);
});

// Perfil do próprio usuário (conta aprovada: o AuthMiddleware só libera /me antes da aprovação)
UserRoutes.put("/me/profile", middleware.handle, (req: Request, res: Response) => {
  return userController.updateProfile(req, res);
});

UserRoutes.put("/me/password", middleware.handle, (req: Request, res: Response) => {
  return userController.changePassword(req, res);
});

UserRoutes.get(
  "/list-unapproved-users",
  middleware.handle,
  (req: Request, res: Response) => {
    return userController.listUnapprovedUsers(req, res);
  },
);

UserRoutes.put(
  "/user/:id/approve",
  middleware.handle,
  (req: Request, res: Response) => {
    return userController.approve(req, res);
  },
);

UserRoutes.delete(
  "/user/:id/disapprove",
  middleware.handle,
  (req: Request, res: Response) => {
    return userController.disapprove(req, res);
  },
);

UserRoutes.get(
  "/list/users",
  middleware.handle,
  (req: Request, res: Response) => {
    return userController.list(req, res);
  },
);

UserRoutes.put(
  "/user/:id/role",
  middleware.handle,
  (req: Request, res: Response) => {
    return userController.updateRole(req, res);
  },
);
