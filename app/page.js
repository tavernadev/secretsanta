import { cookies } from 'next/headers';
import { db } from '../lib/db.js';
import { getGroup, MIN_PEOPLE, slugify } from '../lib/game.js';
import { Create, Room } from './game.js';

export const dynamic = 'force-dynamic';

export default async function Page({ searchParams }) {
  const slug = slugify((await searchParams).group);
  const header = (
    <>
      <img className="logo" src="/santa.png" alt="Los Danados" width={180} height={180} />
      <h1>Secret Santa dos Danados</h1>
    </>
  );
  let content;
  if (!slug) {
    content = <Create header={header} />;
  } else {
    try {
      const group = await getGroup(db(), slug, (await cookies()).get(`ssd_${slug}`)?.value);
      content = group ? (
        <Room key={slug} {...group} min={MIN_PEOPLE} header={header} />
      ) : (
        <>{header}<p>Esse grupo não existe. <a href="/">Criar um grupo</a></p></>
      );
    } catch (error) {
      console.error(error);
      content = <>{header}<p className="error">Não consegui conectar ao banco de dados.</p></>;
    }
  }
  return <main>{content}</main>;
}
