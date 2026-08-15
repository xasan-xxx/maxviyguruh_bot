import { Context } from "grammy";
import { Session as DbSession } from "@prisma/client";

export interface SessionFlavor {
  dbSession: DbSession;
}

export type MyContext = Context & SessionFlavor;
