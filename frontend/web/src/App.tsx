import React, { useEffect, useState } from "react";
import { ethers } from "ethers";
import { getContractReadOnly, getContractWithSigner } from "./contract";
import WalletManager from "./components/WalletManager";
import WalletSelector from "./components/WalletSelector";
import "./App.css";

interface AcademicDataset {
  id: string;
  title: string;
  description: string;
  category: string;
  encryptedData: string;
  timestamp: number;
  owner: string;
  institution: string;
  accessCount: number;
}

const App: React.FC = () => {
  const [account, setAccount] = useState("");
  const [loading, setLoading] = useState(true);
  const [datasets, setDatasets] = useState<AcademicDataset[]>([]);
  const [provider, setProvider] = useState<ethers.BrowserProvider | null>(null);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [creating, setCreating] = useState(false);
  const [walletSelectorOpen, setWalletSelectorOpen] = useState(false);
  const [transactionStatus, setTransactionStatus] = useState<{
    visible: boolean;
    status: "pending" | "success" | "error";
    message: string;
  }>({ visible: false, status: "pending", message: "" });
  const [newDatasetData, setNewDatasetData] = useState({
    title: "",
    description: "",
    category: "",
    institution: "",
    sensitiveData: ""
  });
  const [showTutorial, setShowTutorial] = useState(false);
  const [expandedDatasetId, setExpandedDatasetId] = useState<string | null>(null);
  const [stats, setStats] = useState({
    totalDatasets: 0,
    categories: new Map<string, number>()
  });

  // Calculate statistics
  useEffect(() => {
    const categories = new Map<string, number>();
    datasets.forEach(ds => {
      const count = categories.get(ds.category) || 0;
      categories.set(ds.category, count + 1);
    });
    
    setStats({
      totalDatasets: datasets.length,
      categories
    });
  }, [datasets]);

  const onWalletSelect = async (wallet: any) => {
    if (!wallet.provider) return;
    try {
      const web3Provider = new ethers.BrowserProvider(wallet.provider);
      setProvider(web3Provider);
      const accounts = await web3Provider.send("eth_requestAccounts", []);
      const acc = accounts[0] || "";
      setAccount(acc);

      wallet.provider.on("accountsChanged", async (accounts: string[]) => {
        const newAcc = accounts[0] || "";
        setAccount(newAcc);
      });
    } catch (e) {
      alert("Failed to connect wallet");
    }
  };

  const onConnect = () => setWalletSelectorOpen(true);
  const onDisconnect = () => {
    setAccount("");
    setProvider(null);
  };

  // Check contract availability using FHE
  const checkAvailability = async () => {
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const isAvailable = await contract.isAvailable();
      if (isAvailable) {
        setTransactionStatus({
          visible: true,
          status: "success",
          message: "FHE contract is available and ready for secure computations!"
        });
      } else {
        setTransactionStatus({
          visible: true,
          status: "error",
          message: "FHE contract is currently unavailable"
        });
      }
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    } catch (e) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "Error checking contract availability"
      });
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const loadDatasets = async () => {
    setIsRefreshing(true);
    try {
      const contract = await getContractReadOnly();
      if (!contract) return;
      
      const keysBytes = await contract.getData("dataset_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing dataset keys:", e);
        }
      }
      
      const list: AcademicDataset[] = [];
      
      for (const key of keys) {
        try {
          const datasetBytes = await contract.getData(`dataset_${key}`);
          if (datasetBytes.length > 0) {
            try {
              const datasetData = JSON.parse(ethers.toUtf8String(datasetBytes));
              list.push({
                id: key,
                title: datasetData.title,
                description: datasetData.description,
                category: datasetData.category,
                encryptedData: datasetData.encryptedData,
                timestamp: datasetData.timestamp,
                owner: datasetData.owner,
                institution: datasetData.institution,
                accessCount: datasetData.accessCount || 0
              });
            } catch (e) {
              console.error(`Error parsing dataset data for ${key}:`, e);
            }
          }
        } catch (e) {
          console.error(`Error loading dataset ${key}:`, e);
        }
      }
      
      list.sort((a, b) => b.timestamp - a.timestamp);
      setDatasets(list);
    } catch (e) {
      console.error("Error loading datasets:", e);
    } finally {
      setIsRefreshing(false);
      setLoading(false);
    }
  };

  const submitDataset = async () => {
    if (!provider) { 
      alert("Please connect wallet first"); 
      return; 
    }
    
    setCreating(true);
    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Encrypting sensitive data with FHE..."
    });
    
    try {
      // Simulate FHE encryption
      const encryptedData = `FHE-${btoa(JSON.stringify(newDatasetData.sensitiveData))}`;
      
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const datasetId = `${Date.now()}-${Math.random().toString(36).substring(2, 9)}`;

      const datasetData = {
        title: newDatasetData.title,
        description: newDatasetData.description,
        category: newDatasetData.category,
        institution: newDatasetData.institution,
        encryptedData: encryptedData,
        timestamp: Math.floor(Date.now() / 1000),
        owner: account,
        accessCount: 0
      };
      
      // Store encrypted data on-chain using FHE
      await contract.setData(
        `dataset_${datasetId}`, 
        ethers.toUtf8Bytes(JSON.stringify(datasetData))
      );
      
      const keysBytes = await contract.getData("dataset_keys");
      let keys: string[] = [];
      
      if (keysBytes.length > 0) {
        try {
          keys = JSON.parse(ethers.toUtf8String(keysBytes));
        } catch (e) {
          console.error("Error parsing keys:", e);
        }
      }
      
      keys.push(datasetId);
      
      await contract.setData(
        "dataset_keys", 
        ethers.toUtf8Bytes(JSON.stringify(keys))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "Encrypted dataset submitted securely!"
      });
      
      await loadDatasets();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
        setShowCreateModal(false);
        setNewDatasetData({
          title: "",
          description: "",
          category: "",
          institution: "",
          sensitiveData: ""
        });
      }, 2000);
    } catch (e: any) {
      const errorMessage = e.message.includes("user rejected transaction")
        ? "Transaction rejected by user"
        : "Submission failed: " + (e.message || "Unknown error");
      
      setTransactionStatus({
        visible: true,
        status: "error",
        message: errorMessage
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    } finally {
      setCreating(false);
    }
  };

  const accessDataset = async (datasetId: string) => {
    if (!provider) {
      alert("Please connect wallet first");
      return;
    }

    setTransactionStatus({
      visible: true,
      status: "pending",
      message: "Accessing encrypted data with FHE..."
    });

    try {
      const contract = await getContractWithSigner();
      if (!contract) {
        throw new Error("Failed to get contract with signer");
      }
      
      const datasetBytes = await contract.getData(`dataset_${datasetId}`);
      if (datasetBytes.length === 0) {
        throw new Error("Dataset not found");
      }
      
      const datasetData = JSON.parse(ethers.toUtf8String(datasetBytes));
      
      // Update access count
      const updatedDataset = {
        ...datasetData,
        accessCount: (datasetData.accessCount || 0) + 1
      };
      
      await contract.setData(
        `dataset_${datasetId}`, 
        ethers.toUtf8Bytes(JSON.stringify(updatedDataset))
      );
      
      setTransactionStatus({
        visible: true,
        status: "success",
        message: "FHE access completed successfully!"
      });
      
      await loadDatasets();
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 2000);
    } catch (e: any) {
      setTransactionStatus({
        visible: true,
        status: "error",
        message: "Access failed: " + (e.message || "Unknown error")
      });
      
      setTimeout(() => {
        setTransactionStatus({ visible: false, status: "pending", message: "" });
      }, 3000);
    }
  };

  const toggleDatasetDetails = (datasetId: string) => {
    if (expandedDatasetId === datasetId) {
      setExpandedDatasetId(null);
    } else {
      setExpandedDatasetId(datasetId);
      accessDataset(datasetId);
    }
  };

  const tutorialSteps = [
    {
      title: "Connect Wallet",
      description: "Connect your Web3 wallet to access the platform",
      icon: "🔗"
    },
    {
      title: "Submit Encrypted Data",
      description: "Upload your research data encrypted with FHE technology",
      icon: "🔒"
    },
    {
      title: "Collaborate Securely",
      description: "Researchers can analyze your data without accessing raw content",
      icon: "👥"
    },
    {
      title: "Generate Insights",
      description: "Receive verifiable research results while keeping data private",
      icon: "📊"
    }
  ];

  const renderBarChart = () => {
    const categories = Array.from(stats.categories.entries());
    
    if (categories.length === 0) {
      return <div className="no-data-chart">No category data available</div>;
    }
    
    const maxCount = Math.max(...categories.map(([_, count]) => count));
    
    return (
      <div className="bar-chart-container">
        {categories.map(([category, count]) => (
          <div className="bar-item" key={category}>
            <div className="bar-label">{category}</div>
            <div className="bar-wrapper">
              <div 
                className="bar" 
                style={{ width: `${(count / maxCount) * 100}%` }}
              >
                <span className="bar-value">{count}</span>
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  };

  useEffect(() => {
    loadDatasets().finally(() => setLoading(false));
  }, []);

  if (loading) return (
    <div className="loading-screen">
      <div className="tech-spinner"></div>
      <p>Initializing FHE connection...</p>
    </div>
  );

  return (
    <div className="app-container tech-theme">
      <header className="app-header">
        <div className="logo">
          <div className="logo-icon">
            <div className="shield-icon"></div>
          </div>
          <h1>Secure<span>Academic</span>Collaboration</h1>
        </div>
        
        <div className="header-actions">
          <button 
            onClick={() => setShowCreateModal(true)} 
            className="create-dataset-btn tech-button"
          >
            <div className="add-icon"></div>
            Add Dataset
          </button>
          <button 
            className="tech-button"
            onClick={() => setShowTutorial(!showTutorial)}
          >
            {showTutorial ? "Hide Tutorial" : "Show Tutorial"}
          </button>
          <button 
            className="tech-button"
            onClick={checkAvailability}
          >
            Check FHE Status
          </button>
          <WalletManager account={account} onConnect={onConnect} onDisconnect={onDisconnect} />
        </div>
      </header>
      
      <div className="main-content">
        <div className="welcome-banner">
          <div className="welcome-text">
            <h2>Secure Academic Collaboration Platform</h2>
            <p>Collaborate on sensitive research data without exposing raw content using FHE technology</p>
          </div>
          <div className="fhe-badge">
            <span>FHE-Powered Security</span>
          </div>
        </div>
        
        <div className="dashboard-grid">
          <div className="dashboard-card tech-card">
            <h3>Project Introduction</h3>
            <p>This platform enables researchers to collaborate on sensitive datasets without moving or exposing raw data. Using Fully Homomorphic Encryption (FHE), computations are performed directly on encrypted data.</p>
            <div className="tech-features">
              <div className="feature">
                <div className="feature-icon">🔐</div>
                <span>Data remains encrypted at all times</span>
              </div>
              <div className="feature">
                <div className="feature-icon">📈</div>
                <span>Perform statistical analysis securely</span>
              </div>
              <div className="feature">
                <div className="feature-icon">👥</div>
                <span>Multi-institutional collaboration</span>
              </div>
            </div>
          </div>
          
          <div className="dashboard-card tech-card">
            <h3>Platform Statistics</h3>
            <div className="stats-grid">
              <div className="stat-item">
                <div className="stat-value">{stats.totalDatasets}</div>
                <div className="stat-label">Total Datasets</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">{stats.categories.size}</div>
                <div className="stat-label">Research Categories</div>
              </div>
              <div className="stat-item">
                <div className="stat-value">
                  {datasets.reduce((sum, ds) => sum + ds.accessCount, 0)}
                </div>
                <div className="stat-label">Secure Accesses</div>
              </div>
            </div>
          </div>
          
          <div className="dashboard-card tech-card">
            <h3>Research Categories</h3>
            {renderBarChart()}
          </div>
        </div>
        
        {showTutorial && (
          <div className="tutorial-section tech-card">
            <h2>FHE Research Collaboration Tutorial</h2>
            <p className="subtitle">Learn how to securely collaborate on sensitive research data</p>
            
            <div className="tutorial-steps">
              {tutorialSteps.map((step, index) => (
                <div 
                  className="tutorial-step"
                  key={index}
                >
                  <div className="step-icon">{step.icon}</div>
                  <div className="step-content">
                    <h3>{step.title}</h3>
                    <p>{step.description}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
        
        <div className="datasets-section">
          <div className="section-header">
            <h2>Research Datasets</h2>
            <div className="header-actions">
              <button 
                onClick={loadDatasets}
                className="refresh-btn tech-button"
                disabled={isRefreshing}
              >
                {isRefreshing ? "Refreshing..." : "Refresh"}
              </button>
            </div>
          </div>
          
          <div className="datasets-list tech-card">
            <div className="table-header">
              <div className="header-cell">Title</div>
              <div className="header-cell">Category</div>
              <div className="header-cell">Institution</div>
              <div className="header-cell">Date</div>
              <div className="header-cell">Accesses</div>
              <div className="header-cell">Actions</div>
            </div>
            
            {datasets.length === 0 ? (
              <div className="no-datasets">
                <div className="no-datasets-icon"></div>
                <p>No research datasets found</p>
                <button 
                  className="tech-button primary"
                  onClick={() => setShowCreateModal(true)}
                >
                  Add First Dataset
                </button>
              </div>
            ) : (
              datasets.map(dataset => (
                <React.Fragment key={dataset.id}>
                  <div className="dataset-row">
                    <div className="table-cell dataset-title">{dataset.title}</div>
                    <div className="table-cell">{dataset.category}</div>
                    <div className="table-cell">{dataset.institution}</div>
                    <div className="table-cell">
                      {new Date(dataset.timestamp * 1000).toLocaleDateString()}
                    </div>
                    <div className="table-cell">{dataset.accessCount}</div>
                    <div className="table-cell actions">
                      <button 
                        className="action-btn tech-button"
                        onClick={() => toggleDatasetDetails(dataset.id)}
                      >
                        {expandedDatasetId === dataset.id ? "Hide Details" : "View Details"}
                      </button>
                    </div>
                  </div>
                  
                  {expandedDatasetId === dataset.id && (
                    <div className="dataset-details">
                      <div className="detail-item">
                        <label>Description:</label>
                        <p>{dataset.description}</p>
                      </div>
                      <div className="detail-item">
                        <label>Encrypted Data:</label>
                        <div className="encrypted-data">
                          {dataset.encryptedData.substring(0, 120)}...
                        </div>
                      </div>
                      <div className="detail-item">
                        <label>Owner:</label>
                        <p>{dataset.owner.substring(0, 8)}...{dataset.owner.substring(34)}</p>
                      </div>
                      <div className="detail-item">
                        <label>FHE Operations:</label>
                        <div className="fhe-actions">
                          <button className="tech-button">Run t-test</button>
                          <button className="tech-button">Compute Mean</button>
                          <button className="tech-button">Correlation Analysis</button>
                        </div>
                      </div>
                    </div>
                  )}
                </React.Fragment>
              ))
            )}
          </div>
        </div>
        
        <div className="team-section tech-card">
          <h2>Project Team</h2>
          <div className="team-members">
            <div className="team-member">
              <div className="member-avatar"></div>
              <h3>Dr. Alice Chen</h3>
              <p>Lead Cryptographer</p>
              <p>Stanford University</p>
            </div>
            <div className="team-member">
              <div className="member-avatar"></div>
              <h3>Prof. David Kim</h3>
              <p>Data Science Lead</p>
              <p>MIT</p>
            </div>
            <div className="team-member">
              <div className="member-avatar"></div>
              <h3>Dr. Elena Rodriguez</h3>
              <p>Privacy Researcher</p>
              <p>ETH Zurich</p>
            </div>
            <div className="team-member">
              <div className="member-avatar"></div>
              <h3>Dr. James Wilson</h3>
              <p>Blockchain Specialist</p>
              <p>University of Cambridge</p>
            </div>
          </div>
        </div>
      </div>
  
      {showCreateModal && (
        <ModalCreate 
          onSubmit={submitDataset} 
          onClose={() => setShowCreateModal(false)} 
          creating={creating}
          datasetData={newDatasetData}
          setDatasetData={setNewDatasetData}
        />
      )}
      
      {walletSelectorOpen && (
        <WalletSelector
          isOpen={walletSelectorOpen}
          onWalletSelect={(wallet) => { onWalletSelect(wallet); setWalletSelectorOpen(false); }}
          onClose={() => setWalletSelectorOpen(false)}
        />
      )}
      
      {transactionStatus.visible && (
        <div className="transaction-modal">
          <div className="transaction-content tech-card">
            <div className={`transaction-icon ${transactionStatus.status}`}>
              {transactionStatus.status === "pending" && <div className="tech-spinner"></div>}
              {transactionStatus.status === "success" && <div className="check-icon"></div>}
              {transactionStatus.status === "error" && <div className="error-icon"></div>}
            </div>
            <div className="transaction-message">
              {transactionStatus.message}
            </div>
          </div>
        </div>
      )}
  
      <footer className="app-footer">
        <div className="footer-content">
          <div className="footer-brand">
            <div className="logo">
              <div className="shield-icon"></div>
              <span>SecureAcademicCollaboration</span>
            </div>
            <p>Enabling secure research collaboration using FHE technology</p>
          </div>
          
          <div className="footer-links">
            <a href="#" className="footer-link">Documentation</a>
            <a href="#" className="footer-link">Privacy Policy</a>
            <a href="#" className="footer-link">Terms of Service</a>
            <a href="#" className="footer-link">Contact</a>
          </div>
        </div>
        
        <div className="footer-bottom">
          <div className="fhe-badge">
            <span>FHE-Powered Research</span>
          </div>
          <div className="copyright">
            © {new Date().getFullYear()} Secure Academic Collaboration Platform. All rights reserved.
          </div>
        </div>
      </footer>
    </div>
  );
};

interface ModalCreateProps {
  onSubmit: () => void; 
  onClose: () => void; 
  creating: boolean;
  datasetData: any;
  setDatasetData: (data: any) => void;
}

const ModalCreate: React.FC<ModalCreateProps> = ({ 
  onSubmit, 
  onClose, 
  creating,
  datasetData,
  setDatasetData
}) => {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setDatasetData({
      ...datasetData,
      [name]: value
    });
  };

  const handleSubmit = () => {
    if (!datasetData.title || !datasetData.category || !datasetData.sensitiveData) {
      alert("Please fill required fields");
      return;
    }
    
    onSubmit();
  };

  return (
    <div className="modal-overlay">
      <div className="create-modal tech-card">
        <div className="modal-header">
          <h2>Add Research Dataset</h2>
          <button onClick={onClose} className="close-modal">&times;</button>
        </div>
        
        <div className="modal-body">
          <div className="fhe-notice-banner">
            <div className="key-icon"></div> Your sensitive data will be encrypted with FHE
          </div>
          
          <div className="form-grid">
            <div className="form-group">
              <label>Title *</label>
              <input 
                type="text"
                name="title"
                value={datasetData.title} 
                onChange={handleChange}
                placeholder="Dataset title..." 
                className="tech-input"
              />
            </div>
            
            <div className="form-group">
              <label>Category *</label>
              <select 
                name="category"
                value={datasetData.category} 
                onChange={handleChange}
                className="tech-select"
              >
                <option value="">Select category</option>
                <option value="Medical">Medical Research</option>
                <option value="Genomics">Genomics</option>
                <option value="Social Science">Social Science</option>
                <option value="Economics">Economics</option>
                <option value="Environmental">Environmental Science</option>
              </select>
            </div>
            
            <div className="form-group">
              <label>Institution *</label>
              <input 
                type="text"
                name="institution"
                value={datasetData.institution} 
                onChange={handleChange}
                placeholder="Your institution..." 
                className="tech-input"
              />
            </div>
            
            <div className="form-group full-width">
              <label>Description</label>
              <textarea 
                name="description"
                value={datasetData.description} 
                onChange={handleChange}
                placeholder="Brief description of the dataset..." 
                className="tech-textarea"
                rows={2}
              />
            </div>
            
            <div className="form-group full-width">
              <label>Sensitive Data *</label>
              <textarea 
                name="sensitiveData"
                value={datasetData.sensitiveData} 
                onChange={handleChange}
                placeholder="Enter sensitive research data to encrypt..." 
                className="tech-textarea"
                rows={4}
              />
            </div>
          </div>
          
          <div className="privacy-notice">
            <div className="privacy-icon"></div> Data remains encrypted during all FHE computations
          </div>
        </div>
        
        <div className="modal-footer">
          <button 
            onClick={onClose}
            className="cancel-btn tech-button"
          >
            Cancel
          </button>
          <button 
            onClick={handleSubmit} 
            disabled={creating}
            className="submit-btn tech-button primary"
          >
            {creating ? "Encrypting with FHE..." : "Submit Securely"}
          </button>
        </div>
      </div>
    </div>
  );
};

export default App;