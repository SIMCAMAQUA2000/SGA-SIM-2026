// app/(app)/dashboard/page.tsx

'use client';

import { useState, useEffect } from 'react';
import Link from 'next/link';
import {
  ResponsiveContainer,
  PieChart, Pie, Cell,
  BarChart, Bar, XAxis, YAxis, CartesianGrid,
  Tooltip, Legend
} from 'recharts';
import { collection, onSnapshot, query, where } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '@/lib/firebase';
import { useAuth } from '@/components/FirebaseProvider';

type PieChartData = {
  name: string;
  value: number;
};

type BarChartData = {
  name: string;
  RNCs: number;
};

const COLORS: { [key: string]: string } = {
  'Pendente': '#F59E0B',
  'Conforme': '#10B981',
  'Não Conforme': '#EF4444',
  'Outro': '#6B7280',
};

export default function DashboardPage() {
  const { user, isAuthReady, canGlobalRead } = useAuth();
  const [pieData, setPieData] = useState<PieChartData[]>([]);
  const [barData, setBarData] = useState<BarChartData[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!isAuthReady || !user) return;

    const reqQuery = canGlobalRead
      ? query(collection(db, 'requisicoes'))
      : query(collection(db, 'requisicoes'), where('ownerId', '==', user.uid));

    const unsubscribe = onSnapshot(
      reqQuery,
      (snapshot) => {
        const statusCounts: { [key: string]: number } = {};
        const rncCounts: { [key: string]: number } = {};

        snapshot.docs.forEach((docSnap) => {
          const req = docSnap.data();
          const status = (req.status as string) || 'Outro';
          statusCounts[status] = (statusCounts[status] || 0) + 1;

          if (status === 'Não Conforme') {
            const nome = (req.estabelecimento_nome as string) || 'Estabelecimento Desconhecido';
            rncCounts[nome] = (rncCounts[nome] || 0) + 1;
          }
        });

        setPieData(
          Object.keys(statusCounts).map((key) => ({
            name: key,
            value: statusCounts[key],
          }))
        );

        setBarData(
          Object.keys(rncCounts)
            .map((key) => ({
              name: key,
              RNCs: rncCounts[key],
            }))
            .sort((a, b) => b.RNCs - a.RNCs)
        );

        setLoading(false);
      },
      (error) => {
        setLoading(false);
        handleFirestoreError(error, OperationType.LIST, 'requisicoes');
      }
    );

    return () => unsubscribe();
  }, [isAuthReady, user, canGlobalRead]);

  return (
    <div className="flex justify-center min-h-screen bg-gray-100 py-10">
      <div className="w-full max-w-6xl p-8 bg-white rounded-lg shadow-md">

        <div className="flex justify-between items-center mb-8">
          <h1 className="text-3xl font-bold text-gray-800">
            Dashboard de Análises
          </h1>
          <div className="flex items-center space-x-4">
            <Link href="/historico" className="px-6 py-2 font-bold text-gray-700 bg-gray-200 rounded-md hover:bg-gray-300">
              Ver Histórico
            </Link>
          </div>
        </div>

        {/* ----- Seção do Gráfico de Pizza ----- */}
        <div className="text-gray-800">
          <h2 className="text-2xl font-semibold text-gray-700 mb-6">
            Status Geral das Requisições
          </h2>
          {loading ? (
            <div className="text-center p-10 h-[400px]">Carregando dados...</div>
          ) : pieData.length === 0 ? (
            <div className="text-center p-10 text-gray-500">
              Nenhuma requisição cadastrada ainda.
            </div>
          ) : (
            <div style={{ width: '100%', height: 400 }}>
              <ResponsiveContainer>
                <PieChart>
                  <Pie
                    data={pieData}
                    cx="50%"
                    cy="50%"
                    labelLine={false}
                    outerRadius={150}
                    fill="#8884d8"
                    dataKey="value"
                    label={({ name, value }) => `${name}: ${value}`}
                  >
                    {pieData.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[entry.name] || COLORS['Outro']} />
                    ))}
                  </Pie>
                  <Tooltip />
                  <Legend />
                </PieChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

        {/* ----- Seção do Gráfico de Barras ----- */}
        <div className="text-gray-800 mt-12">
          <h2 className="text-2xl font-semibold text-gray-700 mb-6">
            Estabelecimentos com Mais Não Conformidades (RNCs)
          </h2>
          {loading ? (
            <div className="text-center p-10 h-[400px]">Carregando dados...</div>
          ) : barData.length === 0 ? (
            <div className="text-center p-10 text-gray-500">
              Nenhuma &quot;Não Conformidade&quot; registrada.
            </div>
          ) : (
            <div style={{ width: '100%', height: 400 }}>
              <ResponsiveContainer>
                <BarChart
                  data={barData}
                  margin={{
                    top: 5,
                    right: 30,
                    left: 20,
                    bottom: 5,
                  }}
                >
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="name" />
                  <YAxis allowDecimals={false} />
                  <Tooltip />
                  <Legend />
                  <Bar dataKey="RNCs" fill={COLORS['Não Conforme']} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          )}
        </div>

      </div>
    </div>
  );
}