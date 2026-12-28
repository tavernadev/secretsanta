'use server';

import { cookies } from 'next/headers';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { db } from '../lib/db.js';
import * as game from '../lib/game.js';

// The cookie is how a browser is recognised as one member of one group.
async function remember(slug, token) {
  (await cookies()).set(`ssd_${slug}`, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    maxAge: 60 * 60 * 24 * 365,
  });
}

const tokenFor = async (slug) => (await cookies()).get(`ssd_${slug}`)?.value;

export async function createGroup(groupName, adminName) {
  const made = await game.createGroup(db(), groupName, adminName);
  if (made.error) return made.error;
  await remember(made.slug, made.token);
  redirect(`/?group=${made.slug}`);
}

export async function joinGroup(slug, name) {
  const slugged = game.slugify(slug);
  const joined = await game.joinGroup(db(), slugged, name);
  if (joined.token) await remember(slugged, joined.token);
  revalidatePath('/');
  return joined.error ?? null;
}

export async function removeMember(slug, id) {
  const slugged = game.slugify(slug);
  const result = await game.removeMember(db(), slugged, await tokenFor(slugged), Number(id));
  revalidatePath('/');
  return result.error ?? null;
}

export async function runDraw(slug) {
  const slugged = game.slugify(slug);
  const result = await game.runDraw(db(), slugged, await tokenFor(slugged));
  revalidatePath('/');
  return result.error ?? null;
}
