import React from 'react';
import { PageContainer, PageHeader } from '../components/ui/PageHeader';
import { PlanUsagePanel } from '../components/team/PlanUsagePanel';
import { TeamPanel } from '../components/team/TeamPanel';
import { useLocale } from '../context/LocaleContext';

export const TeamPage: React.FC = () => {
  const { t } = useLocale();
  return (
    <PageContainer>
      <PageHeader title={t('team.title')} />
      <PlanUsagePanel />
      <TeamPanel />
    </PageContainer>
  );
};
