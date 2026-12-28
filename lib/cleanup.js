// Deletes every group and member. The first version's `participants` table is no longer used, so it is dropped.
export function cleanup(sql) {
  return sql.begin(async (tx) => {
    await tx`truncate members, groups restart identity`;
    await tx`drop table if exists participants`;
  });
}
