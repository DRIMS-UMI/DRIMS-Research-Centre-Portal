import React from 'react';
import { ResponsiveContainer, BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip, Legend } from 'recharts';
import { Card, CardContent, CardHeader, CardTitle } from '../../components/ui/card';
import { STATUS_COLORS, STUDENT_COLORS, BRAND, monthLabel } from './submissionsCalc';

const STATUS_KEYS = ['Reviewed', 'Waiting', 'Overdue'];
const axisTick = { fontSize: 11, fill: '#626263' };
const tooltipStyle = { fontSize: 12, borderRadius: 8 };

const ChartCard = ({ title, note, children, className = '' }) => (
  <Card className={className}>
    <CardHeader className="pb-2">
      <CardTitle className="text-base">{title}</CardTitle>
      {note && <p className="text-xs text-gray-500">{note}</p>}
    </CardHeader>
    <CardContent>{children}</CardContent>
  </Card>
);

const Empty = () => <div className="flex h-40 items-center justify-center text-sm text-gray-500">No documents for these filters.</div>;

const stackedBars = (keys, colors, layout) => keys.map((k, i) => (
  <Bar
    key={k}
    dataKey={k}
    stackId="a"
    fill={colors[k]}
    stroke="#ffffff"
    strokeWidth={1}
    maxBarSize={layout === 'vertical' ? 22 : 36}
    radius={i === keys.length - 1 ? (layout === 'vertical' ? [0, 4, 4, 0] : [4, 4, 0, 0]) : 0}
  />
));

const SubmissionsCharts = ({ charts, recentDays = 30 }) => {
  const studentKeys = Object.keys(charts.students);
  const studentData = [{ name: 'Students', ...charts.students }];
  const supervisorHeight = Math.max(160, charts.supervisors.length * 30 + 50);

  return (
    <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
      <ChartCard title="Documents submitted per month" note="Coloured by each document's review status today." className="lg:col-span-2">
        {charts.monthly.length ? (
          <ResponsiveContainer width="100%" height={260}>
            <BarChart data={charts.monthly} margin={{ top: 8, right: 8, left: -12, bottom: 0 }}>
              <CartesianGrid vertical={false} stroke="#eceef2" />
              <XAxis dataKey="month" tickFormatter={monthLabel} tick={axisTick} axisLine={false} tickLine={false} minTickGap={16} />
              <YAxis tick={axisTick} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip cursor={{ fill: 'rgba(35,56,143,0.06)' }} labelFormatter={monthLabel} contentStyle={tooltipStyle} />
              <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} />
              {stackedBars(STATUS_KEYS, STATUS_COLORS, 'horizontal')}
            </BarChart>
          </ResponsiveContainer>
        ) : <Empty />}
      </ChartCard>

      <ChartCard title="Supervised students" note={`New = supervised for ${recentDays} days or less.`}>
        <ResponsiveContainer width="100%" height={140}>
          <BarChart data={studentData} layout="vertical" margin={{ top: 4, right: 16, left: 0, bottom: 0 }}>
            <XAxis type="number" tick={axisTick} axisLine={false} tickLine={false} allowDecimals={false} />
            <YAxis type="category" dataKey="name" hide />
            <Tooltip cursor={false} contentStyle={tooltipStyle} />
            <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} />
            {stackedBars(studentKeys, STUDENT_COLORS, 'vertical')}
          </BarChart>
        </ResponsiveContainer>
      </ChartCard>

      <ChartCard title="Documents by type">
        {charts.types.length ? (
          <ResponsiveContainer width="100%" height={Math.max(140, charts.types.length * 30 + 30)}>
            <BarChart data={charts.types} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 0 }}>
              <CartesianGrid horizontal={false} stroke="#eceef2" />
              <XAxis type="number" tick={axisTick} axisLine={false} tickLine={false} allowDecimals={false} />
              <YAxis type="category" dataKey="type" tick={axisTick} axisLine={false} tickLine={false} width={100} />
              <Tooltip cursor={{ fill: 'rgba(35,56,143,0.06)' }} contentStyle={tooltipStyle} />
              <Bar dataKey="count" name="Documents" fill={BRAND} radius={[0, 4, 4, 0]} maxBarSize={22} />
            </BarChart>
          </ResponsiveContainer>
        ) : <Empty />}
      </ChartCard>

      <ChartCard title="Documents by supervisor" note={`Top ${charts.supervisors.length || 10}, most overdue first.`} className="lg:col-span-2">
        {charts.supervisors.some((r) => r.Reviewed + r.Waiting + r.Overdue > 0) ? (
          <ResponsiveContainer width="100%" height={supervisorHeight}>
            <BarChart data={charts.supervisors} layout="vertical" margin={{ top: 4, right: 24, left: 8, bottom: 0 }}>
              <CartesianGrid horizontal={false} stroke="#eceef2" />
              <XAxis type="number" tick={axisTick} axisLine={false} tickLine={false} allowDecimals={false} />
              <YAxis type="category" dataKey="name" tick={axisTick} axisLine={false} tickLine={false} width={170} />
              <Tooltip cursor={{ fill: 'rgba(35,56,143,0.06)' }} contentStyle={tooltipStyle} />
              <Legend iconType="square" wrapperStyle={{ fontSize: 12 }} />
              {stackedBars(STATUS_KEYS, STATUS_COLORS, 'vertical')}
            </BarChart>
          </ResponsiveContainer>
        ) : <Empty />}
      </ChartCard>
    </div>
  );
};

export default SubmissionsCharts;
