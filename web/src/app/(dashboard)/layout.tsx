import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { SESSION_COOKIE } from "@/lib/constants";
import { verifySessionToken } from "@/lib/auth";
import { DashboardShell } from "@/components/dashboard/dashboard-shell";

export const dynamic = "force-dynamic";

export default async function DashboardLayout({ children }: { children: React.ReactNode }) {
  const token = cookies().get(SESSION_COOKIE)?.value;
  const session = token ? verifySessionToken(token) : null;
  if (!session) redirect("/login");

  const [user, room] = await Promise.all([
    prisma.user.findUnique({
      where: { id: session.userId },
      select: { id: true, name: true, email: true },
    }),
    prisma.room.findUnique({ where: { userId: session.userId }, select: { roomId: true } }),
  ]);
  if (!user || !room) redirect("/login");

  return (
    <DashboardShell user={user} roomId={room.roomId}>
      {children}
    </DashboardShell>
  );
}
