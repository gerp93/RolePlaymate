import { HashRouter as Router, Routes, Route, Navigate, useParams } from 'react-router-dom';
import CharacterList from './pages/CharacterList';
import CharacterDetail from './pages/CharacterDetail';
import GroupList from './pages/GroupList';
import GroupDetail from './pages/GroupDetail';
import Settings from './pages/Settings';
import PromptSettings from './pages/PromptSettings';
import ModelTuning from './pages/ModelTuning';
import Chat from './pages/Chat';
import Assistant from './pages/Assistant';
import WorldBookList from './pages/WorldBookList';
import WorldBookDetail from './pages/WorldBookDetail';
import About from './pages/About';
import Hardpoint from './pages/Hardpoint';
import Layout from './components/Layout';
import { ThemeProvider } from './context/ThemeContext';
import { SecurityProvider } from './context/SecurityContext';
import './themes.css';

function PersonaRedirect() {
  const { personaId } = useParams();
  return <Navigate to={personaId ? `/characters/${personaId}` : '/characters'} replace />;
}

function App() {
  return (
    <ThemeProvider>
      <SecurityProvider>
        <Router>
          <Layout>
            <Routes>
              <Route path="/" element={<Navigate to="/chat" replace />} />
              <Route path="/characters" element={<CharacterList />} />
              <Route path="/characters/:characterId" element={<CharacterDetail />} />
              <Route path="/groups" element={<GroupList />} />
              <Route path="/groups/:groupId" element={<GroupDetail />} />
              <Route path="/chat" element={<Chat />} />
              <Route path="/chat/:conversationId" element={<Chat />} />
              <Route path="/assistant" element={<Assistant />} />
              <Route path="/assistant/:conversationId" element={<Assistant />} />
              {/* Personas are characters now, with the same ids: old links land on the character. */}
              <Route path="/personas" element={<Navigate to="/characters" replace />} />
              <Route path="/personas/:personaId" element={<PersonaRedirect />} />
              <Route path="/world-books" element={<WorldBookList />} />
              <Route path="/world-books/:lorebookId" element={<WorldBookDetail />} />
              <Route path="/settings" element={<Settings />} />
              <Route path="/about" element={<About />} />
              <Route path="/prompt-tuning" element={<PromptSettings />} />
              <Route path="/model-tuning" element={<ModelTuning />} />
              <Route path="/hardpoint" element={<Hardpoint />} />
            </Routes>
          </Layout>
        </Router>
      </SecurityProvider>
    </ThemeProvider>
  );
}

export default App;
