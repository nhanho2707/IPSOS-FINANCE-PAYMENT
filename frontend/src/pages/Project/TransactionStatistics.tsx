import TransactionStatisticsPanel from "../../components/TransactionStatisticsPanel";
import { useProjectContext } from "../../hook/useProjectContext";

const TransactionStatistics: React.FC = () => {
  const { projectId, project } = useProjectContext();

  return <TransactionStatisticsPanel projectId={projectId} projectCode={project?.internal_code} />;
};

export default TransactionStatistics;
