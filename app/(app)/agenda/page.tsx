// app/(app)/agenda/page.tsx

'use client';

import { useState, useEffect } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/lib/firebase';
import { useAuth } from '@/components/FirebaseProvider';

import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import interactionPlugin from '@fullcalendar/interaction';
import listPlugin from '@fullcalendar/list';

type CalendarEvent = {
  id: string;
  title: string;
  start: string;
  url: string;
  backgroundColor: string;
  borderColor: string;
};

export default function AgendaPage() {
  const router = useRouter();
  const { user, isAuthReady, isAdmin, canGlobalRead, permissions } = useAuth();
  const [events, setEvents] = useState<CalendarEvent[]>([]);
  const [loading, setLoading] = useState(true);
  const canCreateReq = isAdmin || permissions.criar_requisicoes;

  useEffect(() => {
    if (!isAuthReady || !user) return;

    const reqQuery = canGlobalRead
      ? query(collection(db, 'requisicoes'))
      : query(collection(db, 'requisicoes'), where('ownerId', '==', user.uid));

    const unsubscribe = onSnapshot(
      reqQuery,
      (snapshot) => {
        const formattedEvents: CalendarEvent[] = snapshot.docs
          .map((docSnap) => ({ id: docSnap.id, ...docSnap.data() } as Record<string, unknown>))
          .filter(
            (req) =>
              req.status === 'Pendente' &&
              typeof req.data_coleta === 'string' &&
              req.data_coleta.length >= 10
          )
          .map((req) => {
            const nomeEstab = (req.estabelecimento_nome as string) || 'N/A';
            const numero = req.numero ?? req.id;

            return {
              id: String(req.id),
              title: `Req. #${numero} - ${nomeEstab}`,
              start: String(req.data_coleta),
              url: `/historico/${req.id}`,
              backgroundColor: '#f59e0b',
              borderColor: '#f59e0b',
            };
          });

        setEvents(formattedEvents);
        setLoading(false);
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, 'requisicoes');
      }
    );

    return () => unsubscribe();
  }, [isAuthReady, user, canGlobalRead]);

  const handleEventClick = (clickInfo: { jsEvent: MouseEvent; event: { url?: string } }) => {
    clickInfo.jsEvent.preventDefault();
    if (clickInfo.event.url) {
      router.push(clickInfo.event.url);
    }
  };

  return (
    <div className="flex justify-center min-h-screen bg-gray-100 py-10">
      <div className="w-full max-w-6xl p-8 bg-white rounded-lg shadow-md">

        <div className="flex justify-between items-center mb-8">
          <h1 className="text-3xl font-bold text-gray-800">
            Agenda de Análises Pendentes
          </h1>

          <div className="flex items-center space-x-4">
            <Link href="/historico" className="px-6 py-2 font-bold text-gray-700 bg-gray-200 rounded-md hover:bg-gray-300">
              Ver Histórico
            </Link>
            {canCreateReq && (
              <Link href="/requisicoes/nova" className="px-6 py-2 font-bold text-white bg-blue-600 rounded-md hover:bg-blue-700">
                + Novo Agendamento
              </Link>
            )}
          </div>
        </div>

        <div className="text-gray-800">
          {loading ? (
            <div className="text-center p-10">Carregando agenda...</div>
          ) : (
            <FullCalendar
              plugins={[dayGridPlugin, interactionPlugin, listPlugin]}
              initialView="listWeek"
              headerToolbar={{
                left: 'prev,next today',
                center: 'title',
                right: 'listWeek,dayGridMonth',
              }}
              events={events}
              eventClick={handleEventClick}
              locale="pt-br"
              buttonText={{
                today: 'Hoje',
                month: 'Mês',
                week: 'Semana',
                day: 'Dia',
                listWeek: 'Semana (Lista)',
              }}
              height="auto"
            />
          )}
        </div>

      </div>
    </div>
  );
}