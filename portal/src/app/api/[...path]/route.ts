import { NextResponse } from "next/server";

function apiNotFound(): NextResponse {
  return new NextResponse(null, { status: 404 });
}

export const GET = apiNotFound;
export const POST = apiNotFound;
export const PUT = apiNotFound;
export const PATCH = apiNotFound;
export const DELETE = apiNotFound;
