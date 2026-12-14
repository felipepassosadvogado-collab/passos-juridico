// Versão publicada do sistema: a aba aberta compara com a que ela carregou e pede para atualizar a página.
import { NextResponse } from "next/server";
export const dynamic = "force-dynamic";
export async function GET() { return NextResponse.json({ v: process.env.VERCEL_GIT_COMMIT_SHA || "dev" }, { headers: { "cache-control": "no-store" } }); }
