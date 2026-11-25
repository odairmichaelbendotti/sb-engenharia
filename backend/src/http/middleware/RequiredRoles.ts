import { type NextFunction, type HttpRequest as Request, type HttpResponse as Response } from "../transport.js";
import type { UserRole } from "../../generated/prisma/enums.js";

export class RequiredRoles {
  handle(...allowedRoles: UserRole[]) {
    return function (req: Request, res: Response, next: NextFunction) {
      if (!allowedRoles.includes(req.user.role)) {
        return res.status(403).json({ message: "Forbidden" });
      }
      next();
    };
  }
}
